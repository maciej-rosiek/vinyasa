import { EMPTY_DOCUMENT, PERSONAL_STATUSES, builtInProject, isClosed, positionAmongSiblings, positionBetween } from '@vinyasa/core';
import type { Command, CommandOf, Placement, Project, RecordKind, RecordTypes, Status, Task, Thread } from '@vinyasa/core';

export interface RecordKey {
  kind: RecordKind;
  id: string;
}

export interface OverlayContext {
  userId: string;
  userName: string;
  read<Kind extends RecordKind>(kind: Kind, id: string): RecordTypes[Kind] | undefined;
}

type Projection<Kind extends RecordKind> = (
  command: Command,
  id: string,
  current: RecordTypes[Kind] | undefined,
  context: OverlayContext,
) => RecordTypes[Kind] | undefined;

export function touchedRecords(command: Command): RecordKey[] {
  switch (command.type) {
    case 'createTask':
      return [...taskKeys(command.taskId), ...(command.parentId === null ? [] : [{ kind: 'task' as const, id: command.parentId }])];
    case 'deleteTask':
      return taskKeys(command.taskId);
    case 'describeTask':
      return [{ kind: 'description', id: command.taskId }];
    case 'addComment':
    case 'editComment':
    case 'deleteComment':
    case 'setBlockedBy':
      return [{ kind: 'thread', id: command.taskId }];
    case 'markNotifications':
      return command.notificationIds.map((id) => ({ kind: 'notification', id }));
    case 'saveView':
      return [{ kind: 'view', id: command.view.id }];
    case 'deleteView':
      return [{ kind: 'view', id: command.viewId }];
    case 'addFavorite':
      return [{ kind: 'favorite', id: command.favorite.id }];
    case 'removeFavorite':
      return [{ kind: 'favorite', id: command.favoriteId }];
    case 'changeProjectSetting':
    case 'createProject':
    case 'updateProject':
    case 'setProjectMember':
    case 'deleteProject':
      return [{ kind: 'project', id: command.projectId }];
    case 'saveLabel':
      return [{ kind: 'label', id: command.label.id }];
    case 'deleteLabel':
      return [{ kind: 'label', id: command.labelId }];
    default:
      return [{ kind: 'task', id: command.taskId }];
  }
}

function taskKeys(id: string): RecordKey[] {
  return [
    { kind: 'task', id },
    { kind: 'description', id },
    { kind: 'thread', id },
  ];
}

export const projections: { [Kind in RecordKind]: Projection<Kind> } = {
  user: (_command, _id, current) => current,
  team: (_command, _id, current) => current,
  label: (command, _id, current) => {
    if (command.type === 'saveLabel') {
      return command.label;
    }
    return command.type === 'deleteLabel' ? undefined : current;
  },
  pullRequest: (_command, _id, current) => current,
  reviewRequests: (_command, _id, current) => current,
  task: projectTask,

  description: (command, _id, current) => {
    switch (command.type) {
      case 'createTask':
        return { id: command.taskId, body: command.description ?? EMPTY_DOCUMENT, editable: true };
      case 'describeTask':
        return { id: command.taskId, body: command.body, editable: true };
      case 'deleteTask':
        return undefined;
      default:
        return current;
    }
  },

  thread: (command, _id, current, context) => {
    switch (command.type) {
      case 'createTask':
        return emptyThread(command.taskId);
      case 'deleteTask':
        return undefined;
      case 'addComment':
        return withComment(current ?? emptyThread(command.taskId), command, context);
      case 'editComment':
        return (
          current && {
            ...current,
            activities: current.activities.map((item) => (item.id === command.commentId ? { ...item, body: command.body } : item)),
          }
        );
      case 'deleteComment':
        return current && { ...current, activities: current.activities.filter(({ id }) => id !== command.commentId) };
      case 'setBlockedBy':
        return current && { ...current, blockedByIds: toggled(current.blockedByIds, command.blockerId, command.on) };
      default:
        return current;
    }
  },

  notification: (command, _id, current) => (command.type === 'markNotifications' && current ? { ...current, read: command.read } : current),

  view: (command, _id, current) => {
    if (command.type === 'saveView') {
      return command.view;
    }
    return command.type === 'deleteView' ? undefined : current;
  },

  favorite: (command, _id, current) => {
    if (command.type === 'addFavorite') {
      return command.favorite;
    }
    return command.type === 'removeFavorite' ? undefined : current;
  },

  project: projectProject,
};

function projectProject(command: Command, _id: string, current: Project | undefined, { userId }: OverlayContext): Project | undefined {
  if (command.type === 'createProject') {
    return builtInProject(command, userId);
  }
  if (!current) {
    return undefined;
  }
  switch (command.type) {
    case 'changeProjectSetting':
      return {
        ...current,
        settings: current.settings.map((setting) => (setting.key === command.key ? { ...setting, value: command.value } : setting)),
      };
    case 'updateProject':
      return { ...current, ...definedOnly(command.changes) };
    case 'setProjectMember':
      return { ...current, memberIds: toggled(current.memberIds, command.userId, command.on) };
    case 'deleteProject':
      return undefined;
    default:
      return current;
  }
}

function projectTask(command: Command, id: string, current: Task | undefined, context: OverlayContext): Task | undefined {
  if (command.type === 'createTask') {
    return command.taskId === id ? createdTask(command, context) : current && { ...current, childCount: current.childCount + 1 };
  }
  if (!current) {
    return undefined;
  }
  switch (command.type) {
    case 'deleteTask':
      return undefined;
    case 'updateTask': {
      const { properties, ...changes } = command.changes;
      return { ...current, ...definedOnly(changes), properties: { ...current.properties, ...properties }, updatedAt: now() };
    }
    case 'placeTask':
      return placedTask(current, command, context);
    case 'placeSubIssue': {
      const positionOf = (siblingId: string | null) => {
        const sibling = siblingId === null ? undefined : context.read('task', siblingId);
        return sibling ? positionAmongSiblings(sibling) : null;
      };
      return {
        ...current,
        parentId: command.parentId,
        childPosition: positionBetween(positionOf(command.afterId), positionOf(command.beforeId)),
      };
    }
    case 'addToProject':
      return withPlacement(current, placementIn(command.projectId, command.statusId, null, context));
    case 'removeFromProject':
      return withPlacements(
        current,
        current.placements.filter(({ projectId }) => projectId !== command.projectId),
      );
    case 'setLabel':
      return { ...current, labelIds: toggled(current.labelIds, command.labelId, command.on) };
    case 'setSubscriber':
      return { ...current, subscriberIds: toggled(current.subscriberIds, command.userId, command.on) };
    default:
      return current;
  }
}

function createdTask(command: CommandOf<'createTask'>, context: OverlayContext): Task {
  const placement = command.projectId === null ? null : placementIn(command.projectId, command.statusId, null, context);
  const createdAt = now();
  return {
    id: command.taskId,
    key: null,
    title: command.title,
    statusKind: placement?.statusKind ?? 'unstarted',
    placements: placement ? [placement] : [],
    priority: command.priority,
    estimate: command.estimate,
    labelIds: command.labelIds,
    assigneeId: command.assigneeId,
    creatorId: context.userId,
    subscriberIds: [context.userId],
    startOn: null,
    dueOn: command.dueOn,
    parentId: command.parentId,
    childCount: 0,
    childPosition: null,
    createdAt,
    updatedAt: createdAt,
    completedAt: placement && isClosed(placement.statusKind) ? createdAt : null,
    properties: {},
    url: '',
  };
}

function placedTask(task: Task, command: CommandOf<'placeTask'>, context: OverlayContext): Task {
  if (command.projectId === null) {
    const status = PERSONAL_STATUSES.find(({ id }) => id === command.statusId);
    return status ? { ...task, statusKind: status.kind, completedAt: isClosed(status.kind) ? now() : null, updatedAt: now() } : task;
  }
  const { projectId } = command;
  const positionOf = (id: string | null) =>
    id === null ? null : (context.read('task', id)?.placements.find((placement) => placement.projectId === projectId)?.position ?? null);
  const current = task.placements.find((placement) => placement.projectId === projectId);
  const isReordering = command.beforeId !== null || command.afterId !== null;
  const keepsPosition = !isReordering && current?.statusId === command.statusId;
  const position = keepsPosition ? current.position : positionBetween(positionOf(command.afterId), positionOf(command.beforeId));
  return withPlacement(task, placementIn(projectId, command.statusId, position, context));
}

function placementIn(projectId: string, statusId: string | null, position: number | null, context: OverlayContext): Placement {
  const statuses = context.read('project', projectId)?.statuses ?? [];
  const status: Status = statuses.find(({ id }) => id === statusId) ?? statuses[0] ?? { id: '', name: '', kind: 'unstarted' };
  return {
    projectId,
    statusId: status.id,
    statusName: status.name,
    statusKind: status.kind,
    position: position ?? positionBetween(null, null),
  };
}

function withPlacement(task: Task, placement: Placement): Task {
  const exists = task.placements.some(({ projectId }) => projectId === placement.projectId);
  const placements = exists
    ? task.placements.map((candidate) => (candidate.projectId === placement.projectId ? placement : candidate))
    : [...task.placements, placement];
  const isDone = isClosed(placement.statusKind);
  return {
    ...withPlacements(task, placements),
    statusKind: placement.statusKind,
    completedAt: isDone ? (task.completedAt ?? now()) : null,
  };
}

function withPlacements(task: Task, placements: Placement[]): Task {
  return { ...task, placements, statusKind: placements[0]?.statusKind ?? task.statusKind, updatedAt: now() };
}

function withComment(thread: Thread, command: CommandOf<'addComment'>, context: OverlayContext): Thread {
  const comment = {
    id: command.commentId,
    kind: 'comment' as const,
    authorId: context.userId,
    authorName: context.userName,
    createdAt: now(),
    body: command.body,
  };
  return { ...thread, activities: [...thread.activities, comment] };
}

function emptyThread(id: string): Thread {
  return { id, activities: [], attachments: [], blockedByIds: [], blockingIds: [] };
}

function toggled(values: string[], value: string, on: boolean): string[] {
  const others = values.filter((candidate) => candidate !== value);
  return on ? [...others, value] : others;
}

function definedOnly<T extends object>(changes: T): Partial<T> {
  const defined: Partial<T> = { ...changes };
  for (const key in defined) {
    if (defined[key] === undefined) {
      delete defined[key];
    }
  }
  return defined;
}

function now(): string {
  return new Date().toISOString();
}
