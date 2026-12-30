import { POSITION_STEP, topPosition } from '@vinyasa/core';
import type { Placement, Task } from '@vinyasa/core';
import type { TaskSnapshot } from '../providers/port.ts';
import type { Draft } from './draft.ts';
import type { RecordKey } from './records.ts';
import { projectScope, userScope } from './scopes.ts';

export interface PlacementKey {
  projectId: string;
  statusId: string;
}

export interface WriteOptions {
  userId: string;
  position?: (taskId: string, placement: PlacementKey) => number | null;
}

export function taskRecords(id: string): RecordKey[] {
  return [
    { kind: 'task', id },
    { kind: 'description', id },
    { kind: 'thread', id },
  ];
}

export async function writeTasks(draft: Draft, snapshots: TaskSnapshot[], options: WriteOptions): Promise<PlacementKey[]> {
  await draft.prefetch(
    snapshots.flatMap(({ task }) => [
      ...taskRecords(task.id),
      ...(task.parentId === null ? [] : [{ kind: 'task' as const, id: task.parentId }]),
    ]),
  );
  const authority = await draft.grantsOf(options.userId);
  const moved: PlacementKey[] = [];
  for (const snapshot of snapshots) {
    moved.push(...(await writeTask(draft, snapshot, authority, options)));
  }
  return moved;
}

async function writeTask(
  draft: Draft,
  { task: incoming, description }: TaskSnapshot,
  authority: ReadonlySet<string>,
  { userId, position }: WriteOptions,
): Promise<PlacementKey[]> {
  const previous = await draft.read('task', incoming.id);
  if (previous && previous.updatedAt > incoming.updatedAt) {
    return [];
  }
  const moved: PlacementKey[] = [];
  const placements = incoming.placements.map((placement): Placement => {
    const before = previous?.placements.find(({ projectId }) => projectId === placement.projectId);
    const isInPlace = before?.statusId === placement.statusId;
    const known = placement.position ?? position?.(incoming.id, placement) ?? (isInPlace ? before.position : null);
    if (known === null) {
      moved.push({ projectId: placement.projectId, statusId: placement.statusId });
    }
    return { ...placement, position: known ?? topPosition() };
  });
  const hidden = (previous?.placements ?? []).filter(
    ({ projectId }) => !authority.has(projectScope(projectId)) && placements.every((placement) => placement.projectId !== projectId),
  );
  const knownChildPosition = previous?.parentId === incoming.parentId ? previous.childPosition : null;
  const childPosition = incoming.childPosition ?? knownChildPosition ?? null;
  const task: Task = { ...incoming, childPosition, placements: [...placements, ...hidden] };
  await setTaskScopes(draft, task.id, await scopesFor(draft, task, userId), authority);
  await draft.put('task', task);
  await draft.put('description', description);
  return moved;
}

async function scopesFor(draft: Draft, task: Task, userId: string): Promise<Set<string>> {
  const scopes = new Set(task.placements.map(({ projectId }) => projectScope(projectId)));
  if (task.parentId !== null) {
    (await draft.scopesOf('task', task.parentId)).forEach((scope) => scopes.add(scope));
  }
  if (scopes.size === 0 || task.assigneeId === userId) {
    scopes.add(userScope(userId));
  }
  return scopes;
}

export async function setTaskScopes(
  draft: Draft,
  taskId: string,
  scopes: ReadonlySet<string>,
  authority: ReadonlySet<string>,
): Promise<void> {
  for (const { kind, id } of taskRecords(taskId)) {
    await draft.setScopes(kind, id, scopes, authority);
  }
}

export async function removeTasks(draft: Draft, taskIds: string[]): Promise<void> {
  const keys = taskIds.flatMap(taskRecords);
  await draft.prefetch(keys);
  for (const { kind, id } of keys) {
    await draft.remove(kind, id);
  }
}

export async function applyOrder(draft: Draft, { projectId, statusId }: PlacementKey, orderedTaskIds: string[]): Promise<void> {
  await draft.prefetch(orderedTaskIds.map((id) => ({ kind: 'task', id })));
  for (const [index, taskId] of orderedTaskIds.entries()) {
    const task = await draft.read('task', taskId);
    if (task?.placements.some((placement) => placement.projectId === projectId && placement.statusId === statusId)) {
      const placements = task.placements.map((placement) =>
        placement.projectId === projectId ? { ...placement, position: (index + 1) * POSITION_STEP } : placement,
      );
      await draft.put('task', { ...task, placements });
    }
  }
}
