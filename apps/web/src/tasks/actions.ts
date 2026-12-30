import { EMPTY_DOCUMENT, TEMPORARY_ID_PREFIX, isClosed } from '@vinyasa/core';
import type { Command, CommandOf, Priority, RichNode, Status, StatusKind, Task, View } from '@vinyasa/core';
import { createContext, useContext } from 'react';
import type { Replica, Store } from '../replica/index.ts';
import { showToast } from '../ui/toasts.tsx';
import { primaryProjectId, statusOf, statusesOf } from './statuses.ts';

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
}

export interface Destination {
  projectId: string;
  statusId: string;
  beforeId: string | null;
  afterId: string | null;
}

interface Step {
  command: Command;
  inverse: Command | null;
}

export class Actions {
  readonly #replica: Replica;
  readonly #undoStack: (() => void)[] = [];

  constructor(replica: Replica) {
    this.#replica = replica;
  }

  update(ids: readonly string[], changes: Changes): void {
    this.#run(
      this.#tasks(ids).map((task) => ({ command: updating(task.id, changes), inverse: updating(task.id, previousValues(task, changes)) })),
    );
  }

  setStatus(ids: readonly string[], projectId: string | null, statusId: string): void {
    this.#run(
      this.#tasks(ids)
        .filter((task) => statusOf(task, projectId).id !== statusId)
        .map((task) => this.#placing(task, { projectId, statusId, beforeId: null, afterId: null })),
    );
  }

  setStatusKind(ids: readonly string[], kind: StatusKind): void {
    const tasks = this.#tasks(ids).filter((task) => task.statusKind !== kind);
    const steps = tasks.flatMap((task) => {
      const projectId = primaryProjectId(task);
      const status = statusOfKind(statusesOf(this.#store, projectId), kind);
      return status ? [this.#placing(task, { projectId, statusId: status.id, beforeId: null, afterId: null })] : [];
    });
    this.#run(steps);
    if (steps.length < tasks.length) {
      showToast({ title: `${countOf(tasks.length - steps.length)} not changed`, detail: 'The project has no status of this kind.' });
    }
  }

  move(ids: readonly string[], { projectId, statusId, beforeId, afterId }: Destination): void {
    let above = afterId;
    this.#run(
      this.#tasks(ids).map((task) => {
        const step = this.#placing(task, { projectId, statusId, beforeId, afterId: above });
        above = task.id;
        return step;
      }),
    );
  }

  setLabel(ids: readonly string[], labelId: string, on: boolean): void {
    this.#run(
      this.#tasks(ids)
        .filter((task) => task.labelIds.includes(labelId) !== on)
        .map(({ id: taskId }) => ({
          command: { type: 'setLabel', taskId, labelId, on },
          inverse: { type: 'setLabel', taskId, labelId, on: !on },
        })),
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
      this.#tasks(ids)
        .filter((task) => task.placements.some((placement) => placement.projectId === projectId) !== on)
        .map((task) => {
          const statusId = task.placements.find((placement) => placement.projectId === projectId)?.statusId ?? null;
          const adding: Command = { type: 'addToProject', taskId: task.id, projectId, statusId };
          const removing: Command = { type: 'removeFromProject', taskId: task.id, projectId };
          return on ? { command: adding, inverse: removing } : { command: removing, inverse: adding };
        }),
    );
  }

  create(task: NewTask): string {
    const taskId = temporaryId();
    this.#replica.run([{ type: 'createTask', taskId, ...task }]);
    return taskId;
  }

  delete(ids: readonly string[]): void {
    const tasks = this.#tasks(ids);
    if (tasks.length === 0) {
      return;
    }
    const pending = this.#replica.run(
      tasks.map(({ id }) => ({ type: 'deleteTask', taskId: id })),
      DELETE_DELAY_MS,
    );
    const undo = () => pending.forEach(({ id }) => this.#replica.withdraw(id));
    this.#remember(undo);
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

  saveView(view: View): void {
    this.#replica.run([{ type: 'saveView', view }]);
  }

  deleteView(view: View): void {
    this.#run([{ command: { type: 'deleteView', viewId: view.id }, inverse: { type: 'saveView', view } }]);
    showToast({ title: `View "${view.name}" deleted`, action: { label: 'Undo', run: () => this.undo() } });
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
    const undo = this.#undoStack.pop();
    if (undo) {
      undo();
    } else {
      showToast({ title: 'Nothing to undo' });
    }
  }

  get #store(): Store {
    return this.#replica.store;
  }

  #tasks(ids: readonly string[]): Task[] {
    return ids.flatMap((id) => this.#store.get('task', id) ?? []);
  }

  #placing(task: Task, { projectId, statusId, beforeId, afterId }: Omit<Destination, 'projectId'> & { projectId: string | null }): Step {
    const taskId = task.id;
    const previous = statusOf(task, projectId);
    return {
      command: { type: 'placeTask', taskId, projectId, statusId, beforeId, afterId },
      inverse: { type: 'placeTask', taskId, projectId, statusId: previous.id, ...this.#neighborsOf(task, projectId) },
    };
  }

  #neighborsOf(task: Task, projectId: string | null): { beforeId: string | null; afterId: string | null } {
    const own = task.placements.find((placement) => placement.projectId === projectId);
    if (projectId === null || !own) {
      return { beforeId: null, afterId: null };
    }
    let above: { id: string; position: number } | null = null;
    let below: { id: string; position: number } | null = null;
    for (const { id, placements } of this.#store.tasksIn(projectId)) {
      const other = placements.find((placement) => placement.projectId === projectId);
      if (id === task.id || other?.statusId !== own.statusId) {
        continue;
      }
      if (other.position <= own.position && (above === null || other.position > above.position)) {
        above = { id, position: other.position };
      } else if (other.position > own.position && (below === null || other.position < below.position)) {
        below = { id, position: other.position };
      }
    }
    return { beforeId: below?.id ?? null, afterId: above?.id ?? null };
  }

  #run(steps: Step[]): void {
    if (steps.length === 0) {
      return;
    }
    this.#replica.run(steps.map(({ command }) => command));
    const inverses = steps.flatMap(({ inverse }) => inverse ?? []).toReversed();
    this.#remember(() => this.#replica.run(inverses));
  }

  #remember(undo: () => void): void {
    this.#undoStack.push(undo);
    if (this.#undoStack.length > UNDO_DEPTH) {
      this.#undoStack.shift();
    }
  }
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
  };
}

export function temporaryId(): string {
  return `${TEMPORARY_ID_PREFIX}${crypto.randomUUID()}`;
}

export function countOf(count: number): string {
  return count === 1 ? '1 issue' : `${count} issues`;
}

export function byName(left: { name: string }, right: { name: string }): number {
  return left.name.localeCompare(right.name);
}

function statusOfKind(statuses: Status[], kind: StatusKind): Status | undefined {
  const isKind = (status: Status) => status.kind === kind;
  return statuses.find(isKind) ?? (kind === 'unstarted' ? statuses.find((status) => !isClosed(status.kind)) : undefined);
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
