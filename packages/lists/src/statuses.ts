import { PERSONAL_STATUSES } from '@vinyasa/core';
import type { Status, StatusKind, Task } from '@vinyasa/core';
import type { Records } from './records.ts';

export const STATUS_LABEL = 'Status';
export const PROGRESS_LABEL = 'Progress';

export const KIND_ORDER: readonly StatusKind[] = ['triage', 'started', 'unstarted', 'backlog', 'completed', 'canceled'];

export function primaryProjectId(task: Task): string | null {
  return task.placements[0]?.projectId ?? null;
}

export function statusesOf(records: Records, projectId: string | null): Status[] {
  return projectId === null ? PERSONAL_STATUSES : (records.get('project', projectId)?.statuses ?? []);
}

export function statusOf(task: Task, projectId: string | null = primaryProjectId(task)): Status {
  const placement = task.placements.find((candidate) => candidate.projectId === projectId) ?? task.placements[0];
  if (placement) {
    return { id: placement.statusId, name: placement.statusName, kind: placement.statusKind };
  }
  const isDone = task.completedAt !== null;
  return { id: isDone ? 'done' : 'open', name: isDone ? 'Done' : 'To do', kind: task.statusKind };
}

export function positionIn(task: Task, projectId: string | null): number {
  return task.placements.find((placement) => placement.projectId === projectId)?.position ?? 0;
}

export function progressOf(status: Status, statuses: Status[]): number {
  const started = statuses.filter(({ kind }) => kind === 'started');
  const index = started.findIndex(({ id }) => id === status.id);
  return index < 0 ? 0.5 : (index + 1) / (started.length + 1);
}

export function commonProjectId(tasks: Task[]): string | null | undefined {
  const ids = new Set(tasks.map(primaryProjectId));
  const [first] = ids;
  return ids.size === 1 ? first : undefined;
}
