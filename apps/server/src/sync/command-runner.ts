import { isTemporaryId, positionAmongSiblings, positionBetween } from '@vinyasa/core';
import type { Command, CommandEnvelope, CommandOf, CommandOutcome, Favorite, RecordLine, Task, TaskCommand } from '@vinyasa/core';
import { z } from 'zod';
import { ProviderError } from '../providers/port.ts';
import { readRow, write } from '../storage/index.ts';
import type { Database } from '../storage/index.ts';
import type { Accounts } from './accounts.ts';
import type { Member } from './member.ts';
import type { RecordKey } from './records.ts';
import type { Replica } from './replica.ts';
import { userScope } from './scopes.ts';
import { deleteView, saveView } from './shared-views.ts';
import { removeTasks, taskRecords, writeTasks } from './task-writer.ts';
import { refreshTask, refreshTaskDetails } from './workspace-sync.ts';

const MAX_PARENTS = 8;
const outcomeRow = z.object({ created_id: z.string().nullable() });

interface Effect {
  createdId: string | null;
  touched: RecordKey[];
}

export class CommandRunner {
  readonly #database: Database;
  readonly #accounts: Accounts;
  readonly #reloadProject: (member: Member, projectId: string) => Promise<void>;
  readonly #lastCommandOf = new Map<string, Promise<unknown>>();

  constructor(database: Database, accounts: Accounts, reloadProject: (member: Member, projectId: string) => Promise<void>) {
    this.#database = database;
    this.#accounts = accounts;
    this.#reloadProject = reloadProject;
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
        const retry = error.failure === 'unavailable' || error.failure === 'unauthorized';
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
        await this.#accounts.saveSetting(replica.id, command.projectId, command.key, command.value);
        await this.#reloadProject(member, command.projectId);
        return { createdId: null, touched: [{ kind: 'project', id: command.projectId }] };
      default:
        return executeTaskCommand(member, command);
    }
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
        return { ...command, taskId: await real(command.taskId) };
    }
  }

  #finishedCommand({ replica, userId }: Member, commandId: string): Promise<z.infer<typeof outcomeRow> | undefined> {
    const sql = 'SELECT created_id FROM command_outcomes WHERE replica = ? AND user_id = ? AND command_id = ?';
    return readRow(this.#database, outcomeRow, sql, replica.id, userId, commandId);
  }

  async #createdFrom({ replica, userId }: Member, temporaryId: string): Promise<string | null> {
    const sql = 'SELECT created_id FROM command_outcomes WHERE replica = ? AND user_id = ? AND temporary_id = ?';
    return (await readRow(this.#database, outcomeRow, sql, replica.id, userId, temporaryId))?.created_id ?? null;
  }

  async #remember({ replica, userId }: Member, commandId: string, command: Command, createdId: string | null): Promise<void> {
    await write(
      this.#database,
      `INSERT INTO command_outcomes (replica, user_id, command_id, created_id, temporary_id, created_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (replica, user_id, command_id) DO UPDATE SET created_id = excluded.created_id`,
      replica.id,
      userId,
      commandId,
      createdId,
      temporaryIdOf(command),
      Date.now(),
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
  return ['taskId' in command ? command.taskId : command.type];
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

async function executeTaskCommand(member: Member, command: TaskCommand): Promise<Effect> {
  const { replica, connection, workspaceId, userId } = member;
  const task = command.type === 'createTask' ? null : await replica.read('task', command.taskId);
  const { createdId } = await connection.execute(workspaceId, command, task, await fieldProjectIds(member, task));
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
