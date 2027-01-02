import { EMPTY_DOCUMENT, TEMPORARY_ID_PREFIX, isClosed, positionAmongSiblings } from '@vinyasa/core';
import type { Command, CommandOf, Label, NewProject, Priority, RichNode, Status, StatusKind, Task, View } from '@vinyasa/core';
import { insertionsOf, neighborsAtDrop, positionIn, primaryProjectId, returnsOf, statusOf, statusesOf } from '@vinyasa/lists';
import type { Insertion, Neighbors } from '@vinyasa/lists';
import { createContext, useContext } from 'react';
import type { Replica, Store } from '../replica/index.ts';
import { showToast } from '../ui/toasts.tsx';

const DELETE_DELAY_MS = 5_000;
const UNDO_DEPTH = 50;

export type Changes = CommandOf<'updateTask'>['changes'];

export interface NewTask {
  title: string;
  description: RichNode | null;
  projectId: string | null;
  statusId: string | null;
  parentId: string | null;
  assigneeId: string | null;
  priority: Priority;
  estimate: number | null;
  dueOn: string | null;
  labelIds: string[];
  workspace: string | null;
}

export interface Destination extends Neighbors {
  projectId: string;
  statusId: string;
}

interface Placing extends Neighbors {
  task: Task;
  projectId: string | null;
  statusId: string;
}

interface Undoable {
  what: string;
  undo(): void;
}

interface Step {
  command: Command;
  inverse: Command | null;
}

export class Actions {
  readonly #replica: Replica;
  readonly #undoStack: Undoable[] = [];

  constructor(replica: Replica) {
    this.#replica = replica;
  }

  update(ids: readonly string[], changes: Changes): void {
    const tasks = changes.assigneeId ? this.#tasksBeside(ids, 'user', changes.assigneeId) : this.#tasks(ids);
    this.#run(tasks.map((task) => ({ command: updating(task.id, changes), inverse: updating(task.id, previousValues(task, changes)) })));
  }

  assignToMe(ids: readonly string[]): void {
    this.#run(
      this.#tasks(ids).map((task) => ({
        command: updating(task.id, { assigneeId: this.#store.userIdIn(this.#store.workspaceOf('task', task.id)) }),
        inverse: updating(task.id, { assigneeId: task.assigneeId }),
      })),
    );
  }

  setStatus(ids: readonly string[], projectId: string | null, statusId: string): void {
    this.#place(
      this.#tasks(ids)
        .filter((task) => statusOf(task, projectId).id !== statusId)
        .map((task) => ({ task, projectId, statusId, beforeId: null, afterId: null })),
    );
  }

  setStatusKind(ids: readonly string[], kind: StatusKind): void {
    const tasks = this.#tasks(ids).filter((task) => task.statusKind !== kind);
    const placings = tasks.flatMap((task): Placing[] => {
      const projectId = primaryProjectId(task);
      const status = statusOfKind(statusesOf(this.#store, projectId), kind);
      return status ? [{ task, projectId, statusId: status.id, beforeId: null, afterId: null }] : [];
    });
    this.#place(placings);
    if (placings.length < tasks.length) {
      showToast({ title: `${countOf(tasks.length - placings.length)} not changed`, detail: 'The project has no status of this kind.' });
    }
  }

  move(ids: readonly string[], { projectId, statusId, ...neighbors }: Destination): void {
    this.#place(
      insertionsOf(ids, neighbors).flatMap(({ id, beforeId, afterId }) =>
        this.#tasks([id]).map((task) => ({ task, projectId, statusId, beforeId, afterId })),
      ),
    );
  }

  arrangeBeside(ids: readonly string[], target: { taskId: string; edge: 'above' | 'below' }): void {
    const parentId = this.#store.get('task', target.taskId)?.parentId ?? null;
    if (parentId === null) {
      return;
    }
    const siblings = this.#siblings(parentId);
    const own = ids.filter((id) => siblings.includes(id));
    const neighbors = own.includes(target.taskId) ? null : neighborsAtDrop(siblings, own, target);
    if (neighbors) {
      this.arrangeSubIssues(parentId, own, neighbors);
    }
  }

  arrangeSubIssues(parentId: string, ids: readonly string[], neighbors: Neighbors): void {
    const placing = ({ id: taskId, beforeId, afterId }: Insertion): Command => ({
      type: 'placeSubIssue',
      taskId,
      parentId,
      beforeId,
      afterId,
    });
    this.#runWithUndo(insertionsOf(ids, neighbors).map(placing), returnsOf(this.#siblings(parentId), new Set(ids)).map(placing));
  }

  setLabel(ids: readonly string[], labelId: string, on: boolean): void {
    this.#run(
      this.#tasksBeside(ids, 'label', labelId)
        .filter((task) => task.labelIds.includes(labelId) !== on)
        .map(({ id: taskId }) => ({
          command: { type: 'setLabel', taskId, labelId, on },
          inverse: { type: 'setLabel', taskId, labelId, on: !on },
        })),
    );
  }

  setPropertyOption(ids: readonly string[], propertyId: string, optionId: string, on: boolean): void {
    this.#run(
      this.#tasks(ids).flatMap((task) => {
        const value = task.properties[propertyId] ?? null;
        const chosen = Array.isArray(value) ? value : [];
        if (chosen.includes(optionId) === on) {
          return [];
        }
        const changes = { properties: { [propertyId]: on ? [...chosen, optionId] : chosen.filter((id) => id !== optionId) } };
        return [{ command: updating(task.id, changes), inverse: updating(task.id, previousValues(task, changes)) }];
      }),
    );
  }

  setSubscriber(taskId: string, userId: string, on: boolean): void {
    this.#run([{ command: { type: 'setSubscriber', taskId, userId, on }, inverse: { type: 'setSubscriber', taskId, userId, on: !on } }]);
  }

  setBlockedBy(taskId: string, blockerId: string, on: boolean): void {
    this.#run([
      { command: { type: 'setBlockedBy', taskId, blockerId, on }, inverse: { type: 'setBlockedBy', taskId, blockerId, on: !on } },
    ]);
  }

  setProject(ids: readonly string[], projectId: string, on: boolean): void {
    this.#run(
      this.#tasksBeside(ids, 'project', projectId)
        .filter((task) => task.placements.some((placement) => placement.projectId === projectId) !== on)
        .map((task) => {
          const statusId = task.placements.find((placement) => placement.projectId === projectId)?.statusId ?? null;
          const adding: Command = { type: 'addToProject', taskId: task.id, projectId, statusId };
          const removing: Command = { type: 'removeFromProject', taskId: task.id, projectId };
          return on ? { command: adding, inverse: removing } : { command: removing, inverse: adding };
        }),
    );
  }

  create({ workspace, ...task }: NewTask): string {
    const taskId = temporaryId();
    this.#replica.run([{ type: 'createTask', taskId, ...task }], { workspace: workspace ?? undefined });
    return taskId;
  }

  delete(ids: readonly string[]): void {
    const tasks = this.#tasks(ids);
    if (tasks.length === 0) {
      return;
    }
    const pending = this.#replica.run(
      tasks.map(({ id }) => ({ type: 'deleteTask', taskId: id })),
      { delayMs: DELETE_DELAY_MS },
    );
    const undo = () => pending.forEach((command) => this.#replica.withdraw(command));
    this.remember(`delete ${naming(tasks)}`, undo);
    showToast({ title: tasks.length === 1 ? 'Issue deleted' : `${tasks.length} issues deleted`, action: { label: 'Undo', run: undo } });
  }

  describe(taskId: string, body: RichNode): void {
    this.#replica.run([{ type: 'describeTask', taskId, body }]);
  }

  comment(taskId: string, body: RichNode): void {
    this.#replica.run([{ type: 'addComment', taskId, commentId: temporaryId(), body }]);
  }

  editComment(taskId: string, commentId: string, body: RichNode): void {
    this.#replica.run([{ type: 'editComment', taskId, commentId, body }]);
  }

  deleteComment(taskId: string, commentId: string): void {
    this.#replica.run([{ type: 'deleteComment', taskId, commentId }]);
  }

  markRead(notificationIds: string[], read: boolean): void {
    if (notificationIds.length > 0) {
      this.#replica.run([{ type: 'markNotifications', notificationIds, read }]);
    }
  }

  changeProjectSetting(projectId: string, key: string, value: string): void {
    this.#replica.run([{ type: 'changeProjectSetting', projectId, key, value }]);
  }

  createProject(workspace: string, project: Omit<NewProject, 'projectId'>): string {
    const projectId = crypto.randomUUID();
    this.#replica.run([{ type: 'createProject', projectId, ...project }], { workspace });
    return projectId;
  }

  updateProject(projectId: string, changes: CommandOf<'updateProject'>['changes']): void {
    this.#replica.run([{ type: 'updateProject', projectId, changes }]);
  }

  setProjectMember(projectId: string, userId: string, on: boolean): void {
    this.#replica.run([{ type: 'setProjectMember', projectId, userId, on }]);
  }

  deleteProject(projectId: string): void {
    this.#replica.run([{ type: 'deleteProject', projectId }]);
  }

  saveLabel(workspace: string, label: Label): void {
    this.#replica.run([{ type: 'saveLabel', label }], { workspace });
  }

  deleteLabel(labelId: string): void {
    this.#replica.run([{ type: 'deleteLabel', labelId }]);
  }

  saveView(view: View): void {
    const previous = this.#store.get('view', view.id);
    this.#replica.run([{ type: 'saveView', view }]);
    if (previous) {
      this.remember(`change the view "${previous.name}"`, () => this.#replica.run([{ type: 'saveView', view: previous }]));
    }
  }

  deleteView(view: View): void {
    this.#run([{ command: { type: 'deleteView', viewId: view.id }, inverse: { type: 'saveView', view } }]);
    showToast({
      title: `View "${view.name}" deleted`,
      detail: view.sharing === undefined ? '' : 'Colleagues do not see it any more.',
      action: { label: 'Undo', run: () => this.undo() },
    });
  }

  toggleFavorite(projectId: string): void {
    const known = this.#store.all('favorite').filter((favorite) => favorite.projectId === projectId);
    if (known.length > 0) {
      this.#run(
        known.map((favorite) => ({
          command: { type: 'removeFavorite', favoriteId: favorite.id },
          inverse: { type: 'addFavorite', favorite },
        })),
      );
      return;
    }
    const favorite = { id: crypto.randomUUID(), projectId, createdAt: new Date().toISOString() };
    this.#run([{ command: { type: 'addFavorite', favorite }, inverse: { type: 'removeFavorite', favoriteId: favorite.id } }]);
  }

  undo(): void {
    const last = this.#undoStack.pop();
    if (last) {
      last.undo();
      showToast({ title: `Undone: ${last.what}` });
    } else {
      showToast({ title: 'Nothing to undo' });
    }
  }

  get #store(): Store {
    return this.#replica.store;
  }

  #siblings(parentId: string): string[] {
    return this.#store
      .childrenOf(parentId)
      .toSorted((left, right) => positionAmongSiblings(left) - positionAmongSiblings(right))
      .map(({ id }) => id);
  }

  #tasks(ids: readonly string[]): Task[] {
    return ids.flatMap((id) => this.#store.get('task', id) ?? []);
  }

  #tasksBeside(ids: readonly string[], kind: 'user' | 'label' | 'project', recordId: string): Task[] {
    const tasks = this.#tasks(ids);
    const beside = tasks.filter(({ id }) => {
      const workspace = this.#store.workspaceOf('task', id);
      return workspace !== undefined && this.#store.isIn(workspace, kind, recordId);
    });
    if (beside.length < tasks.length) {
      showToast({
        title: `${countOf(tasks.length - beside.length)} not changed`,
        detail: `"${this.#store.get(kind, recordId)?.name ?? 'This'}" is in another workspace.`,
      });
    }
    return beside;
  }

  #place(placings: Placing[]): void {
    const inverses = [...Map.groupBy(placings, ({ projectId }) => projectId)].flatMap(([projectId, own]) =>
      this.#currentPlaces(
        own.map(({ task }) => task),
        projectId,
      ),
    );
    this.#runWithUndo(placings.map(placingTask), inverses);
  }

  #currentPlaces(tasks: Task[], projectId: string | null): Command[] {
    const statusIn = (task: Task) => statusOf(task, projectId).id;
    return [...Map.groupBy(tasks, statusIn)].flatMap(([statusId, moved]) => {
      if (projectId === null) {
        return moved.map((task) => placingTask({ task, projectId, statusId, beforeId: null, afterId: null }));
      }
      const siblings = this.#store
        .tasksIn(projectId)
        .filter((task) => statusIn(task) === statusId)
        .toSorted((left, right) => positionIn(left, projectId) - positionIn(right, projectId));
      const byId = new Map(moved.map((task) => [task.id, task]));
      return returnsOf(
        siblings.map(({ id }) => id),
        new Set(byId.keys()),
      ).flatMap(({ id, beforeId, afterId }) => {
        const task = byId.get(id);
        return task ? [placingTask({ task, projectId, statusId, beforeId, afterId })] : [];
      });
    });
  }

  #run(steps: Step[]): void {
    this.#runWithUndo(
      steps.map(({ command }) => command),
      steps.flatMap(({ inverse }) => inverse ?? []).toReversed(),
    );
  }

  #runWithUndo(commands: Command[], inverses: Command[]): void {
    if (commands.length === 0) {
      return;
    }
    const taskIds = new Set(commands.flatMap((command) => ('taskId' in command ? command.taskId : [])));
    const what = taskIds.size === 0 ? 'the last change' : `change ${naming(this.#tasks([...taskIds]))}`;
    this.#replica.run(commands);
    this.remember(what, () => this.#replica.run(inverses));
  }

  remember(what: string, undo: () => void): void {
    this.#undoStack.push({ what, undo });
    if (this.#undoStack.length > UNDO_DEPTH) {
      this.#undoStack.shift();
    }
  }
}

function naming(tasks: Task[]): string {
  const [first] = tasks;
  return tasks.length === 1 && first ? `"${first.key ?? first.title}"` : `${tasks.length} issues`;
}

export const ActionsContext = createContext<Actions | null>(null);

export function useActions(): Actions {
  const actions = useContext(ActionsContext);
  if (!actions) {
    throw new Error('the actions are not ready');
  }
  return actions;
}

export function emptyTask(): NewTask {
  return {
    title: '',
    description: EMPTY_DOCUMENT,
    projectId: null,
    statusId: null,
    parentId: null,
    assigneeId: null,
    priority: 0,
    estimate: null,
    dueOn: null,
    labelIds: [],
    workspace: null,
  };
}

export function temporaryId(): string {
  return `${TEMPORARY_ID_PREFIX}${crypto.randomUUID()}`;
}

export function countOf(count: number): string {
  return count === 1 ? '1 issue' : `${count} issues`;
}

function statusOfKind(statuses: Status[], kind: StatusKind): Status | undefined {
  const isKind = (status: Status) => status.kind === kind;
  return statuses.find(isKind) ?? (kind === 'unstarted' ? statuses.find((status) => !isClosed(status.kind)) : undefined);
}

function placingTask({ task, projectId, statusId, beforeId, afterId }: Placing): Command {
  return { type: 'placeTask', taskId: task.id, projectId, statusId, beforeId, afterId };
}

function updating(taskId: string, changes: Changes): Command {
  return { type: 'updateTask', taskId, changes };
}

function previousValues(task: Task, { title, assigneeId, startOn, dueOn, priority, estimate, properties }: Changes): Changes {
  return {
    ...(title === undefined ? {} : { title: task.title }),
    ...(assigneeId === undefined ? {} : { assigneeId: task.assigneeId }),
    ...(startOn === undefined ? {} : { startOn: task.startOn }),
    ...(dueOn === undefined ? {} : { dueOn: task.dueOn }),
    ...(priority === undefined ? {} : { priority: task.priority }),
    ...(estimate === undefined ? {} : { estimate: task.estimate }),
    ...(properties === undefined
      ? {}
      : { properties: Object.fromEntries(Object.keys(properties).map((key) => [key, task.properties[key] ?? null])) }),
  };
}
