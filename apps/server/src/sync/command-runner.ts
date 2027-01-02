import { isManagementCommand, isTemporaryId, positionAmongSiblings, positionBetween } from '@vinyasa/core';
import type {
  Command,
  CommandEnvelope,
  CommandOf,
  CommandOutcome,
  Favorite,
  ManagementCommand,
  RecordLine,
  Task,
  TaskCommand,
} from '@vinyasa/core';
import { ProviderError } from '../providers/port.ts';
import { findOne, tables } from '../storage/index.ts';
import type { Database, RowOf } from '../storage/index.ts';
import type { Accounts } from './accounts.ts';
import type { Member } from './member.ts';
import type { RecordKey } from './records.ts';
import type { Replica } from './replica.ts';
import { projectScope, userScope } from './scopes.ts';
import { deleteView, saveView } from './shared-views.ts';
import { removeTasks, taskRecords, writeTasks } from './task-writer.ts';
import { refreshTask, refreshTaskDetails, refreshTasks, syncDirectory } from './workspace-sync.ts';

const MAX_PARENTS = 8;

interface Effect {
  createdId: string | null;
  touched: RecordKey[];
}

export interface CommandRunnerOptions {
  database: Database;
  accounts: Accounts;
  reloadProject(member: Member, projectId: string): Promise<void>;
  forgetProject(member: Member, projectId: string): Promise<void>;
  refreshGrants(member: Member): Promise<void>;
  alert(member: Member, userIds: readonly string[]): void;
  refused(member: Member): Promise<void>;
}

export class CommandRunner {
  readonly #options: CommandRunnerOptions;
  readonly #database: Database;
  readonly #lastCommandOf = new Map<string, Promise<unknown>>();

  constructor(options: CommandRunnerOptions) {
    this.#options = options;
    this.#database = options.database;
  }

  async runAll(member: Member, envelopes: CommandEnvelope[]): Promise<CommandOutcome[]> {
    return Promise.all(envelopes.map((envelope) => this.#inOrder(member, envelope)));
  }

  async #inOrder(member: Member, envelope: CommandEnvelope): Promise<CommandOutcome> {
    const subjects = subjectsOf(envelope.command).map((subject) => `${member.replica.id}/${subject}`);
    const previous = Promise.allSettled(subjects.map((subject) => this.#lastCommandOf.get(subject)));
    const run = previous.then(() => this.#run(member, envelope));
    subjects.forEach((subject) => this.#lastCommandOf.set(subject, run));
    try {
      return await run;
    } finally {
      subjects.filter((subject) => this.#lastCommandOf.get(subject) === run).forEach((subject) => this.#lastCommandOf.delete(subject));
    }
  }

  async #run(member: Member, { id, command }: CommandEnvelope): Promise<CommandOutcome> {
    const finished = await this.#finishedCommand(member, id);
    const actual = await this.#withRealIds(member, command);
    if (finished) {
      return { id, ok: true, createdId: finished.created_id, lines: await this.#linesOf(member, actual) };
    }
    try {
      const { createdId, touched } = await this.#execute(member, actual);
      await this.#remember(member, id, command, createdId);
      return { id, ok: true, createdId, lines: await member.replica.linesFor(member.userId, touched) };
    } catch (error) {
      if (error instanceof ProviderError) {
        const isRefused = error.failure === 'unauthorized';
        if (isRefused) {
          await this.#options.refused(member);
        }
        const retry = error.failure === 'unavailable' || isRefused;
        return { id, ok: false, message: error.message, retry };
      }
      console.error(error);
      return { id, ok: false, message: 'The change could not be saved', retry: false };
    }
  }

  async #execute(member: Member, command: Command): Promise<Effect> {
    const { replica, connection, workspaceId } = member;
    switch (command.type) {
      case 'saveView':
        return touching('view', await saveView(member, command.view));
      case 'deleteView':
        return touching('view', await deleteView(member, command.viewId));
      case 'addFavorite':
        return touching('favorite', await saveFavorite(member, command.favorite));
      case 'removeFavorite':
        return touching('favorite', await removeFavorite(member, command.favoriteId));
      case 'markNotifications':
        await connection.markNotifications(workspaceId, command.notificationIds, command.read);
        return { createdId: null, touched: await markRead(replica, command) };
      case 'changeProjectSetting':
        await this.#options.accounts.saveSetting(replica.id, command.projectId, command.key, command.value);
        await this.#options.reloadProject(member, command.projectId);
        return { createdId: null, touched: [{ kind: 'project', id: command.projectId }] };
      default: {
        if (isManagementCommand(command)) {
          return this.#manage(member, command);
        }
        return this.#changeTask(member, command);
      }
    }
  }

  async #changeTask(member: Member, command: TaskCommand): Promise<Effect> {
    const { replica, connection, workspaceId } = member;
    const task = command.type === 'createTask' ? null : await replica.read('task', command.taskId);
    const result = await connection.execute(workspaceId, command, task, await fieldProjectIds(member, task));
    const { createdId, alertedUserIds = [], deletedTaskIds = [], changedTaskIds = [], changedProjectIds = [] } = result;
    const effect = await mirrorTaskCommand(member, command, task, createdId);
    if (deletedTaskIds.length > 0) {
      await replica.change((draft) => removeTasks(draft, deletedTaskIds));
    }
    await refreshTasks(member, changedTaskIds);
    for (const projectId of changedProjectIds) {
      await this.#options.reloadProject(member, projectId);
    }
    this.#options.alert(member, alertedUserIds);
    return { createdId, touched: [...effect.touched, ...[...deletedTaskIds, ...changedTaskIds].flatMap(taskRecords)] };
  }

  async #manage(member: Member, command: ManagementCommand): Promise<Effect> {
    const { connection, replica, workspaceId } = member;
    const { reloadProject, forgetProject, refreshGrants } = this.#options;
    if (!connection.manager) {
      throw new ProviderError('rejected', 'Change projects and labels of this workspace in its task tracker');
    }
    const { deletedTaskIds, changedTaskIds } = await connection.manager.execute(workspaceId, command);
    if (command.type === 'saveLabel' || command.type === 'deleteLabel') {
      await syncDirectory(member);
    } else {
      await refreshGrants(member);
    }
    if (command.type === 'deleteProject') {
      await replica.change((draft) => removeTasks(draft, deletedTaskIds));
      await forgetProject(member, command.projectId);
    } else if ('projectId' in command && replica.knownGrantsOf(member.userId).has(projectScope(command.projectId))) {
      await reloadProject(member, command.projectId);
    }
    await refreshTasks(member, changedTaskIds);
    const subject: RecordKey =
      'projectId' in command
        ? { kind: 'project', id: command.projectId }
        : { kind: 'label', id: command.type === 'saveLabel' ? command.label.id : command.labelId };
    return { createdId: null, touched: [subject, ...changedTaskIds.flatMap(taskRecords)] };
  }

  async #withRealIds(member: Member, command: Command): Promise<Command> {
    const real = async (id: string) => (isTemporaryId(id) ? ((await this.#createdFrom(member, id)) ?? id) : id);
    switch (command.type) {
      case 'createTask':
        return command.parentId === null ? command : { ...command, parentId: await real(command.parentId) };
      case 'placeTask':
        return {
          ...command,
          taskId: await real(command.taskId),
          beforeId: command.beforeId === null ? null : await real(command.beforeId),
          afterId: command.afterId === null ? null : await real(command.afterId),
        };
      case 'placeSubIssue':
        return {
          ...command,
          taskId: await real(command.taskId),
          parentId: command.parentId === null ? null : await real(command.parentId),
          beforeId: command.beforeId === null ? null : await real(command.beforeId),
          afterId: command.afterId === null ? null : await real(command.afterId),
        };
      case 'setBlockedBy':
        return { ...command, taskId: await real(command.taskId), blockerId: await real(command.blockerId) };
      case 'editComment':
      case 'deleteComment':
        return { ...command, taskId: await real(command.taskId), commentId: await real(command.commentId) };
      case 'saveView':
      case 'deleteView':
      case 'addFavorite':
      case 'removeFavorite':
      case 'markNotifications':
      case 'changeProjectSetting':
        return command;
      default:
        return isManagementCommand(command) ? command : { ...command, taskId: await real(command.taskId) };
    }
  }

  #finishedCommand({ replica, userId }: Member, commandId: string): Promise<RowOf<typeof tables.commandOutcomes> | undefined> {
    return findOne(this.#database, tables.commandOutcomes, { replica: replica.id, user_id: userId, command_id: commandId });
  }

  async #createdFrom({ replica, userId }: Member, temporaryId: string): Promise<string | null> {
    const outcome = await findOne(this.#database, tables.commandOutcomes, {
      replica: replica.id,
      user_id: userId,
      temporary_id: temporaryId,
    });
    return outcome?.created_id ?? null;
  }

  async #remember({ replica, userId }: Member, commandId: string, command: Command, createdId: string | null): Promise<void> {
    await this.#database.upsert(
      tables.commandOutcomes,
      [
        {
          replica: replica.id,
          user_id: userId,
          command_id: commandId,
          created_id: createdId,
          temporary_id: temporaryIdOf(command),
          created_at: Date.now(),
        },
      ],
      ['created_id'],
    );
  }

  #linesOf(member: Member, command: Command): Promise<RecordLine[]> {
    return member.replica.linesFor(member.userId, 'taskId' in command ? taskRecords(command.taskId) : []);
  }
}

function subjectsOf(command: Command): string[] {
  if (command.type === 'placeSubIssue') {
    return [command.taskId, `order/${command.parentId}`];
  }
  if (command.type === 'placeTask' && (command.beforeId !== null || command.afterId !== null)) {
    return [command.taskId, `order/${command.projectId}`];
  }
  return ['taskId' in command ? command.taskId : 'projectId' in command ? command.projectId : command.type];
}

function temporaryIdOf(command: Command): string | null {
  if (command.type === 'createTask') {
    return command.taskId;
  }
  return command.type === 'addComment' ? command.commentId : null;
}

function touching(kind: 'view' | 'favorite', id: string): Effect {
  return { createdId: null, touched: [{ kind, id }] };
}

async function saveFavorite({ replica, userId }: Member, favorite: Favorite): Promise<string> {
  await replica.change(async (draft) => {
    await draft.setScopes('favorite', favorite.id, new Set([userScope(userId)]));
    await draft.put('favorite', favorite);
  });
  return favorite.id;
}

async function removeFavorite({ replica, userId }: Member, id: string): Promise<string> {
  await replica.change((draft) => draft.setScopes('favorite', id, new Set(), new Set([userScope(userId)])));
  return id;
}

async function fieldProjectIds({ replica }: Member, task: Task | null): Promise<string[]> {
  let source = task;
  for (let depth = 0; source && depth < MAX_PARENTS; depth += 1) {
    if (source.placements.length > 0) {
      return source.placements.map(({ projectId }) => projectId);
    }
    source = source.parentId === null ? null : await replica.read('task', source.parentId);
  }
  return [];
}

async function mirrorTaskCommand(member: Member, command: TaskCommand, task: Task | null, createdId: string | null): Promise<Effect> {
  const { replica, connection, userId } = member;
  switch (command.type) {
    case 'createTask': {
      const taskId = createdId ?? command.taskId;
      await refreshTask(member, taskId, false);
      if (command.parentId !== null) {
        await refreshTask(member, command.parentId, false);
      }
      return { createdId, touched: [...taskRecords(taskId), ...(command.parentId === null ? [] : taskRecords(command.parentId))] };
    }
    case 'deleteTask': {
      await replica.change((draft) => removeTasks(draft, [command.taskId]));
      if (task?.parentId) {
        await refreshTask(member, task.parentId, false);
      }
      return { createdId, touched: [...taskRecords(command.taskId), ...(task?.parentId ? taskRecords(task.parentId) : [])] };
    }
    case 'placeTask': {
      const position = await positionFor(replica, command);
      const snapshot = await connection.task(command.taskId);
      await replica.change((draft) =>
        writeTasks(draft, [snapshot], {
          userId,
          position: (_taskId, placement) =>
            placement.projectId === command.projectId && placement.statusId === command.statusId ? position : null,
        }),
      );
      return { createdId, touched: taskRecords(command.taskId) };
    }
    case 'placeSubIssue': {
      const formerParentId = task?.parentId ?? null;
      const changedIds =
        formerParentId === command.parentId ? [] : [command.taskId, formerParentId, command.parentId].filter((id) => id !== null);
      for (const taskId of changedIds) {
        await refreshTask(member, taskId, false);
      }
      await placeAmongSiblings(replica, command);
      return { createdId, touched: [command.taskId, ...changedIds].flatMap(taskRecords) };
    }
    case 'addComment':
    case 'editComment':
    case 'deleteComment':
    case 'setBlockedBy':
      await refreshTaskDetails(member, command.taskId, false);
      return { createdId, touched: taskRecords(command.taskId) };
    default:
      await refreshTask(member, command.taskId, false);
      return { createdId, touched: taskRecords(command.taskId) };
  }
}

async function positionFor(
  replica: Replica,
  { taskId, projectId, statusId, beforeId, afterId }: CommandOf<'placeTask'>,
): Promise<number | null> {
  const positionIn = async (id: string | null) =>
    id === null ? null : (placementIn(await replica.read('task', id), projectId)?.position ?? null);
  const isReordering = beforeId !== null || afterId !== null;
  const current = placementIn(await replica.read('task', taskId), projectId);
  if (!isReordering && current?.statusId === statusId) {
    return current.position;
  }
  return positionBetween(await positionIn(afterId), await positionIn(beforeId));
}

async function placeAmongSiblings(replica: Replica, { taskId, beforeId, afterId }: CommandOf<'placeSubIssue'>): Promise<void> {
  await replica.change(async (draft) => {
    const positionOf = async (id: string | null) => {
      const sibling = id === null ? null : await draft.read('task', id);
      return sibling ? positionAmongSiblings(sibling) : null;
    };
    const task = await draft.read('task', taskId);
    if (task) {
      await draft.put('task', { ...task, childPosition: positionBetween(await positionOf(afterId), await positionOf(beforeId)) });
    }
  });
}

function placementIn(task: Task | null, projectId: string | null) {
  return task?.placements.find((placement) => placement.projectId === projectId);
}

async function markRead(replica: Replica, { notificationIds, read }: CommandOf<'markNotifications'>): Promise<RecordKey[]> {
  const keys = notificationIds.map((id): RecordKey => ({ kind: 'notification', id }));
  await replica.change(async (draft) => {
    await draft.prefetch(keys);
    for (const id of notificationIds) {
      const notification = await draft.read('notification', id);
      if (notification) {
        await draft.put('notification', { ...notification, read });
      }
    }
  });
  return keys;
}
