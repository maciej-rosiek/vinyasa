import { POSITION_STEP, TEMPORARY_ID_PREFIX, mentionedUserIds, positionBetween } from '@vinyasa/core';
import type { CommandOf, StatusKind, TaskCommand } from '@vinyasa/core';
import { PRIORITY_LABEL } from '@vinyasa/lists';
import { randomUUID } from 'node:crypto';
import { findOne, tables } from '../../storage/index.ts';
import type { Queries } from '../../storage/index.ts';
import { ProviderError } from '../port.ts';
import type { CommandResult } from '../port.ts';
import { announceComment, notify, recordActivity, recordEvent } from './activity.ts';
import { readableTask, visibleProject } from './membership.ts';
import type { Membership } from './membership.ts';
import {
  childrenOf,
  eraseTasks,
  findTask,
  personalStatus,
  saveTask,
  siblingPosition,
  statusIn,
  tasksInProject,
  withStatusKind,
} from './stored-tasks.ts';
import type { StoredPlacement, StoredTask } from './stored-tasks.ts';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const MAX_PARENTS = 50;

export interface Change {
  queries: Queries;
  membership: Membership;
  revision: number;
}

export interface StoredResult extends CommandResult {
  removedFileIds?: string[];
}

export async function executeCommand(change: Change, command: TaskCommand): Promise<StoredResult> {
  if (command.type === 'createTask') {
    return createTask(change, command);
  }
  const { queries, membership } = change;
  const { task } = await ownReadableTask(change, command.taskId);
  const save = (changed: StoredTask) => saveTask(queries, membership.workspace.id, change.revision, changed);

  switch (command.type) {
    case 'updateTask':
      return updateTask(change, task, command);
    case 'describeTask':
      await save({ ...task, description: command.body });
      return { createdId: null, alertedUserIds: await notifyNewMentions(change, task, command) };
    case 'placeTask':
      return placeTask(change, task, command);
    case 'placeSubIssue':
      return placeSubIssue(change, task, command);
    case 'addToProject': {
      const project = visibleProject(membership, command.projectId);
      if (task.placements.some(({ projectId }) => projectId === project.id)) {
        return { createdId: null };
      }
      return changeStatus(change, task, placementAt(membership, project.id, command.statusId, positionBetween(null, null)));
    }
    case 'removeFromProject': {
      visibleProject(membership, command.projectId);
      await save(keptBy(membership.personId, withoutPlacement(membership, task, command.projectId)));
      return { createdId: null, alertedUserIds: task.subscriberIds };
    }
    case 'setLabel':
      await requireLabels(change, [command.labelId]);
      await save({ ...task, labelIds: toggled(task.labelIds, command.labelId, command.on) });
      return { createdId: null };
    case 'setSubscriber':
      await requireMember(change, command.userId);
      await save({ ...task, subscriberIds: toggled(task.subscriberIds, command.userId, command.on) });
      return { createdId: null, alertedUserIds: [command.userId] };
    case 'setBlockedBy':
      return setBlockedBy(change, task, command);
    case 'deleteTask':
      return deleteTasks(change, [task]);
    case 'addComment':
      return addComment(change, task, command);
    case 'editComment':
    case 'deleteComment': {
      await requireOwnComment(change, task, command.commentId);
      await (command.type === 'editComment'
        ? queries.update(tables.ownActivities, { id: command.commentId }, { body: JSON.stringify(command.body) })
        : queries.remove(tables.ownActivities, { id: command.commentId }));
      await save(task);
      return { createdId: null };
    }
  }
}

async function createTask(change: Change, command: CommandOf<'createTask'>): Promise<StoredResult> {
  const { queries, membership, revision } = change;
  const { workspace, personId } = membership;
  const id = createdIdOf(command.taskId);
  const existing = await findOne(queries, tables.ownTasks, { id });
  if (existing) {
    return { createdId: (await ownReadableTask(change, id)).task.id };
  }
  if (command.parentId !== null) {
    await ownReadableTask(change, command.parentId);
  }
  await requireLabels(change, command.labelIds);
  if (command.assigneeId !== null) {
    await requireMember(change, command.assigneeId);
  }
  const placement =
    command.projectId === null
      ? null
      : placementAt(membership, visibleProject(membership, command.projectId).id, command.statusId, positionBetween(null, null));
  const number = workspace.last_number + 1;
  await queries.update(tables.ownWorkspaces, { id: workspace.id }, { last_number: number });
  const now = new Date().toISOString();
  const mentioned = command.description === null ? [] : mentionedUserIds(command.description);
  const task: StoredTask = withStatusKind(
    {
      id,
      number,
      parentId: command.parentId,
      assigneeId: command.assigneeId,
      title: command.title,
      statusKind: 'unstarted',
      placements: placement ? [placement] : [],
      priority: command.priority,
      estimate: command.estimate,
      labelIds: [...new Set(command.labelIds)],
      creatorId: personId,
      subscriberIds: [...new Set([personId, ...(command.assigneeId === null ? [] : [command.assigneeId])])],
      startOn: null,
      dueOn: command.dueOn,
      childPosition: null,
      createdAt: now,
      updatedAt: now,
      completedAt: null,
      description: command.description ?? { type: 'doc', content: [] },
    },
    placement ? kindOf(membership, placement) : 'unstarted',
  );
  await saveTask(queries, workspace.id, revision, task);
  return {
    createdId: id,
    alertedUserIds: [
      ...(await notify(queries, membership, task, 'assigned', command.assigneeId === null ? [] : [command.assigneeId])),
      ...(await notify(queries, membership, task, 'mention', mentioned)),
    ],
  };
}

async function updateTask(change: Change, task: StoredTask, { changes }: CommandOf<'updateTask'>): Promise<StoredResult> {
  const { queries, membership, revision } = change;
  if (Object.keys(changes.properties ?? {}).length > 0) {
    throw new ProviderError('rejected', 'The projects of this workspace have no fields of their own');
  }
  const {
    title = task.title,
    assigneeId = task.assigneeId,
    startOn = task.startOn,
    dueOn = task.dueOn,
    priority = task.priority,
    estimate = task.estimate,
  } = changes;
  const isReassigned = assigneeId !== task.assigneeId;
  if (isReassigned && assigneeId !== null) {
    await requireMember(change, assigneeId);
  }
  const subscriberIds = assigneeId === null ? task.subscriberIds : [...new Set([...task.subscriberIds, assigneeId])];
  const changed = { ...task, title, assigneeId, startOn, dueOn, priority, estimate, subscriberIds };
  await saveTask(queries, membership.workspace.id, revision, changed);
  const events = [
    ...(title === task.title ? [] : [`changed the title to "${title}"`]),
    ...(isReassigned ? [assigneeId === null ? 'removed the assignee' : `assigned it to ${await nameOf(queries, assigneeId)}`] : []),
    ...(startOn === task.startOn ? [] : [startOn === null ? 'removed the start date' : `changed the start date to ${startOn}`]),
    ...(dueOn === task.dueOn ? [] : [dueOn === null ? 'removed the due date' : `changed the due date to ${dueOn}`]),
    ...(priority === task.priority ? [] : [`changed the priority to ${PRIORITY_LABEL[priority]}`]),
    ...(estimate === task.estimate ? [] : [estimate === null ? 'removed the estimate' : `changed the estimate to ${estimate}`]),
  ];
  for (const event of events) {
    await recordEvent(queries, membership, task.id, event);
  }
  if (!isReassigned) {
    return { createdId: null };
  }
  const notified = await notify(queries, membership, changed, 'assigned', assigneeId === null ? [] : [assigneeId]);
  return { createdId: null, alertedUserIds: [...notified, ...[task.assigneeId, assigneeId].filter((id) => id !== null)] };
}

async function notifyNewMentions(
  { queries, membership }: Change,
  task: StoredTask,
  { body }: CommandOf<'describeTask'>,
): Promise<string[]> {
  const known = new Set(mentionedUserIds(task.description));
  return notify(
    queries,
    membership,
    task,
    'mention',
    mentionedUserIds(body).filter((id) => !known.has(id)),
  );
}

async function placeTask(change: Change, task: StoredTask, command: CommandOf<'placeTask'>): Promise<StoredResult> {
  const { membership } = change;
  const { projectId, statusId, beforeId, afterId } = command;
  if (projectId === null) {
    const status = personalStatus(statusId);
    if (!status) {
      throw new ProviderError('rejected', 'There is no such status');
    }
    return changeStatus(change, withStatusKind(task, status.kind), null, task);
  }
  const project = visibleProject(membership, projectId);
  if (project.statuses.every(({ id }) => id !== statusId)) {
    throw new ProviderError('rejected', 'This status does not exist any more');
  }
  const current = task.placements.find((placement) => placement.projectId === projectId);
  if (beforeId === null && afterId === null) {
    const position = current?.statusId === statusId ? current.position : positionBetween(null, null);
    return changeStatus(change, task, { projectId, statusId, position });
  }
  const positionOf = async (id: string | null) => {
    const neighbor = id === null ? null : await findTask(change.queries, id);
    return neighbor?.task.placements.find((placement) => placement.projectId === projectId)?.position ?? null;
  };
  const [above, below] = [await positionOf(afterId), await positionOf(beforeId)];
  if (hasRoomBetween(above, below)) {
    return changeStatus(change, task, { projectId, statusId, position: positionBetween(above, below) });
  }
  await respaceProject(change, projectId);
  const position = positionBetween(await positionOf(afterId), await positionOf(beforeId));
  const { task: respaced } = await ownReadableTask(change, task.id);
  return { ...(await changeStatus(change, respaced, { projectId, statusId, position })), changedProjectIds: [projectId] };
}

async function changeStatus(
  { queries, membership, revision }: Change,
  task: StoredTask,
  placement: StoredPlacement | null,
  before: StoredTask = task,
): Promise<StoredResult> {
  const placed = placement ? withStatusKind(withPlacement(task, placement), kindOf(membership, placement)) : task;
  await saveTask(queries, membership.workspace.id, revision, placed);
  const formerStatusId = before.placements.find(({ projectId }) => projectId === placement?.projectId)?.statusId;
  if (placement ? formerStatusId !== undefined && formerStatusId !== placement.statusId : before.statusKind !== placed.statusKind) {
    await recordEvent(queries, membership, task.id, statusEvent(membership, placement, placed.statusKind));
  }
  const isCompleted = placed.statusKind === 'completed' && before.statusKind !== 'completed';
  const notified = isCompleted ? await notify(queries, membership, placed, 'completed', placed.subscriberIds) : [];
  const wasLoose = before.placements.length === 0 && before.parentId === null;
  return { createdId: null, alertedUserIds: wasLoose ? [...notified, ...before.subscriberIds] : notified };
}

function statusEvent({ projects }: Membership, placement: StoredPlacement | null, statusKind: StatusKind): string {
  if (!placement) {
    return statusKind === 'completed' ? 'completed it' : 'opened it again';
  }
  const status = statusIn(projects, placement);
  return status && !projects.get(placement.projectId)?.isPrivate ? `changed the status to ${status.name}` : 'changed the status';
}

async function placeSubIssue(change: Change, task: StoredTask, command: CommandOf<'placeSubIssue'>): Promise<StoredResult> {
  const { queries, membership, revision } = change;
  const { parentId, beforeId, afterId } = command;
  if (parentId !== null) {
    await ownReadableTask(change, parentId);
    await requireNoCircle(queries, task.id, parentId);
  }
  const save = (changed: StoredTask) => saveTask(queries, membership.workspace.id, revision, changed);
  const alertedUserIds = parentId === task.parentId ? [] : task.subscriberIds;
  const positionOf = async (id: string | null) => {
    const sibling = id === null ? null : await findTask(queries, id);
    return sibling && sibling.task.parentId === parentId ? siblingPosition(sibling.task) : null;
  };
  const [above, below] = [await positionOf(afterId), await positionOf(beforeId)];
  if (hasRoomBetween(above, below) || parentId === null) {
    await save(keptBy(membership.personId, { ...task, parentId, childPosition: positionBetween(above, below) }));
    return { createdId: null, alertedUserIds };
  }
  const siblings = (await childrenOf(queries, parentId)).toSorted((left, right) => siblingPosition(left) - siblingPosition(right));
  const others = siblings.filter(({ id }) => id !== task.id);
  for (const [index, sibling] of others.entries()) {
    await save({ ...sibling, childPosition: (index + 1) * POSITION_STEP });
  }
  await save({ ...task, parentId, childPosition: positionBetween(await positionOf(afterId), await positionOf(beforeId)) });
  return { createdId: null, alertedUserIds, changedTaskIds: [...others.map(({ id }) => id), task.id] };
}

async function setBlockedBy(change: Change, task: StoredTask, { blockerId, on }: CommandOf<'setBlockedBy'>): Promise<StoredResult> {
  const { queries, membership, revision } = change;
  const { workspace } = membership;
  const { task: blocker } = await ownReadableTask(change, blockerId);
  if (blocker.id === task.id) {
    throw new ProviderError('rejected', 'An issue cannot block itself');
  }
  const link = { task_id: task.id, blocker_id: blocker.id };
  if (on) {
    await queries.upsert(tables.ownBlockers, [{ ...link, workspace_id: workspace.id }], ['workspace_id']);
  } else {
    await queries.remove(tables.ownBlockers, link);
  }
  await saveTask(queries, workspace.id, revision, task);
  await saveTask(queries, workspace.id, revision, blocker);
  return { createdId: null };
}

async function addComment(change: Change, task: StoredTask, { commentId, body }: CommandOf<'addComment'>): Promise<StoredResult> {
  const { queries, membership, revision } = change;
  const id = createdIdOf(commentId);
  if (await findOne(queries, tables.ownActivities, { id })) {
    await requireOwnComment(change, task, id);
    return { createdId: id };
  }
  await recordActivity(queries, membership, { id, taskId: task.id, kind: 'comment', body });
  const alertedUserIds = await announceComment(queries, membership, task, body);
  const subscriberIds = [...new Set([...task.subscriberIds, membership.personId, ...alertedUserIds])];
  await saveTask(queries, membership.workspace.id, revision, { ...task, subscriberIds });
  return { createdId: id, alertedUserIds };
}

export async function deleteTasks({ queries, membership, revision }: Change, roots: readonly StoredTask[]): Promise<StoredResult> {
  const deletedTaskIds = new Set<string>();
  const changedTaskIds: string[] = [];
  const waiting = [...roots];
  for (let task = waiting.shift(); task; task = waiting.shift()) {
    if (deletedTaskIds.has(task.id)) {
      continue;
    }
    deletedTaskIds.add(task.id);
    for (const child of await childrenOf(queries, task.id)) {
      if (child.placements.length === 0) {
        waiting.push(child);
      } else {
        changedTaskIds.push(child.id);
        await saveTask(queries, membership.workspace.id, revision, { ...child, parentId: null, childPosition: null });
      }
    }
  }
  const removedFileIds = await eraseTasks(queries, revision, [...deletedTaskIds]);
  return {
    createdId: null,
    deletedTaskIds: [...deletedTaskIds],
    changedTaskIds: changedTaskIds.filter((id) => !deletedTaskIds.has(id)),
    removedFileIds,
  };
}

async function respaceProject({ queries, membership, revision }: Change, projectId: string): Promise<void> {
  const placementOf = (task: StoredTask) => task.placements.find((placement) => placement.projectId === projectId);
  const tasks = (await tasksInProject(queries, membership.workspace.id, projectId)).toSorted(
    (left, right) => (placementOf(left)?.position ?? 0) - (placementOf(right)?.position ?? 0),
  );
  for (const [index, task] of tasks.entries()) {
    const placement = placementOf(task);
    if (placement) {
      const respaced = withPlacement(task, { ...placement, position: (index + 1) * POSITION_STEP });
      await saveTask(queries, membership.workspace.id, revision, respaced);
    }
  }
}

function hasRoomBetween(above: number | null, below: number | null): boolean {
  if (above === null || below === null) {
    return true;
  }
  const middle = positionBetween(above, below);
  return above < middle && middle < below;
}

async function ownReadableTask({ queries, membership }: Change, taskId: string): Promise<{ task: StoredTask }> {
  const { task, membership: found } = await readableTask(queries, membership.personId, taskId);
  if (found.workspace.id !== membership.workspace.id) {
    throw new ProviderError('rejected', 'This issue belongs to another workspace');
  }
  return { task };
}

async function requireNoCircle(queries: Queries, taskId: string, parentId: string): Promise<void> {
  let ancestorId: string | null = parentId;
  for (let depth = 0; ancestorId !== null && depth < MAX_PARENTS; depth += 1) {
    if (ancestorId === taskId) {
      throw new ProviderError('rejected', 'An issue cannot be below itself');
    }
    ancestorId = (await findTask(queries, ancestorId))?.task.parentId ?? null;
  }
}

export async function requireMember({ queries, membership }: Change, personId: string): Promise<void> {
  if (!(await findOne(queries, tables.ownMembers, { workspace_id: membership.workspace.id, person_id: personId }))) {
    throw new ProviderError('rejected', 'This person is not a member of the workspace');
  }
}

async function requireLabels({ queries, membership }: Change, labelIds: readonly string[]): Promise<void> {
  const ids = [...new Set(labelIds)];
  if ((await queries.count(tables.ownLabels, { workspace_id: membership.workspace.id, id: { in: ids } })) !== ids.length) {
    throw new ProviderError('rejected', 'This label does not exist any more');
  }
}

async function requireOwnComment({ queries, membership }: Change, task: StoredTask, commentId: string): Promise<void> {
  const comment = await findOne(queries, tables.ownActivities, { id: commentId, task_id: task.id, kind: 'comment' });
  if (comment?.author_id !== membership.personId) {
    throw new ProviderError('rejected', 'Only the person who wrote this comment can change it');
  }
}

async function nameOf(queries: Queries, personId: string): Promise<string> {
  return (await findOne(queries, tables.people, { id: personId }))?.name ?? 'somebody';
}

function placementAt({ projects }: Membership, projectId: string, statusId: string | null, position: number): StoredPlacement {
  const placement = { projectId, statusId: statusId ?? '', position };
  return { ...placement, statusId: statusIn(projects, placement)?.id ?? '' };
}

function kindOf({ projects }: Membership, placement: StoredPlacement): StatusKind {
  return statusIn(projects, placement)?.kind ?? 'unstarted';
}

function withPlacement(task: StoredTask, placement: StoredPlacement): StoredTask {
  const isKnown = task.placements.some(({ projectId }) => projectId === placement.projectId);
  const placements = isKnown
    ? task.placements.map((candidate) => (candidate.projectId === placement.projectId ? placement : candidate))
    : [...task.placements, placement];
  return { ...task, placements };
}

export function withoutPlacement(membership: Membership, task: StoredTask, projectId: string): StoredTask {
  const placements = task.placements.filter((placement) => placement.projectId !== projectId);
  const [first] = placements;
  return first ? withStatusKind({ ...task, placements }, kindOf(membership, first)) : { ...task, placements };
}

function keptBy(personId: string, task: StoredTask): StoredTask {
  const isLoose = task.parentId === null && task.placements.length === 0;
  return isLoose ? { ...task, subscriberIds: [...new Set([...task.subscriberIds, personId])] } : task;
}

function createdIdOf(temporaryId: string): string {
  const id = temporaryId.slice(TEMPORARY_ID_PREFIX.length);
  return temporaryId.startsWith(TEMPORARY_ID_PREFIX) && UUID.test(id) ? id : randomUUID();
}

function toggled(values: string[], value: string, on: boolean): string[] {
  const others = values.filter((candidate) => candidate !== value);
  return on ? [...others, value] : others;
}
