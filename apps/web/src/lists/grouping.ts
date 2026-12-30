import type { Priority, Status, StatusKind, Task } from '@vinyasa/core';
import type { Store } from '../replica/index.ts';
import { byName } from '../tasks/actions.ts';
import { KIND_ORDER, progressOf, statusOf } from '../tasks/statuses.ts';
import { PRIORITY_LABEL, STATUS_KIND_LABEL } from '../ui/icons.tsx';
import type { Display } from './display.ts';

export type GroupValue =
  | { field: 'status'; status: Status; progress: number }
  | { field: 'kind'; kind: StatusKind }
  | { field: 'assignee'; userId: string | null }
  | { field: 'priority'; priority: Priority }
  | { field: 'project'; projectId: string | null }
  | { field: 'label'; labelId: string | null }
  | { field: 'none' };

export interface TaskGroup {
  id: string;
  label: string;
  value: GroupValue;
  tasks: Task[];
}

const PRIORITIES: Priority[] = [1, 2, 3, 4, 0];
const LAST = '￿';

export function groupTasks(tasks: Task[], display: Display, projectId: string | null, store: Store): TaskGroup[] {
  const groups = emptyGroups(display, projectId, store);
  const byId = new Map(groups.map((group) => [group.id, group]));
  for (const task of tasks) {
    for (const id of groupIdsOf(task, display, projectId)) {
      byId.get(id)?.tasks.push(task);
    }
  }
  const compare = comparisonOf(display, projectId);
  groups.forEach((group) => group.tasks.sort(compare));
  const showEmpty = display.emptyGroups || (display.layout === 'board' && (display.groupBy === 'status' || display.groupBy === 'priority'));
  return groups.filter((group) => group.tasks.length > 0 || showEmpty);
}

function emptyGroups({ groupBy, layout }: Display, projectId: string | null, store: Store): TaskGroup[] {
  const group = (id: string, label: string, value: GroupValue): TaskGroup => ({ id, label, value, tasks: [] });
  switch (groupBy) {
    case 'status': {
      const statuses = projectId === null ? null : (store.get('project', projectId)?.statuses ?? []);
      if (statuses === null) {
        return KIND_ORDER.map((kind) => group(kind, STATUS_KIND_LABEL[kind], { field: 'kind', kind }));
      }
      const ordered =
        layout === 'board' ? statuses : statuses.toSorted((left, right) => KIND_ORDER.indexOf(left.kind) - KIND_ORDER.indexOf(right.kind));
      return ordered.map((status) => group(status.id, status.name, { field: 'status', status, progress: progressOf(status, statuses) }));
    }
    case 'assignee':
      return [
        ...store
          .all('user')
          .toSorted(byName)
          .map(({ id, name }) => group(id, name, { field: 'assignee', userId: id })),
        group('none', 'No assignee', { field: 'assignee', userId: null }),
      ];
    case 'priority':
      return PRIORITIES.map((priority) => group(String(priority), PRIORITY_LABEL[priority], { field: 'priority', priority }));
    case 'project':
      return [
        ...store
          .all('project')
          .toSorted(byName)
          .map(({ id, name }) => group(id, name, { field: 'project', projectId: id })),
        group('none', 'No project', { field: 'project', projectId: null }),
      ];
    case 'label':
      return [
        ...store
          .all('label')
          .toSorted(byName)
          .map(({ id, name }) => group(id, name, { field: 'label', labelId: id })),
        group('none', 'No label', { field: 'label', labelId: null }),
      ];
    case 'none':
      return [group('all', 'All issues', { field: 'none' })];
  }
}

function groupIdsOf(task: Task, { groupBy }: Display, projectId: string | null): string[] {
  switch (groupBy) {
    case 'status': {
      const status = statusOf(task, projectId);
      return [projectId === null ? status.kind : status.id];
    }
    case 'assignee':
      return [task.assigneeId ?? 'none'];
    case 'priority':
      return [String(task.priority)];
    case 'project':
      return task.placements.length === 0 ? ['none'] : task.placements.map((placement) => placement.projectId);
    case 'label':
      return task.labelIds.length === 0 ? ['none'] : task.labelIds;
    case 'none':
      return ['all'];
  }
}

function comparisonOf({ orderBy }: Display, projectId: string | null): (left: Task, right: Task) => number {
  const newestFirst = (left: Task, right: Task) => compareText(right.createdAt, left.createdAt);
  switch (orderBy) {
    case 'manual':
      return (left, right) => positionIn(left, projectId) - positionIn(right, projectId) || newestFirst(left, right);
    case 'priority':
      return (left, right) =>
        rankOf(left.priority) - rankOf(right.priority) || compareText(left.dueOn ?? LAST, right.dueOn ?? LAST) || newestFirst(left, right);
    case 'updated':
      return (left, right) => compareText(right.updatedAt, left.updatedAt);
    case 'created':
      return newestFirst;
    case 'due':
      return (left, right) => compareText(left.dueOn ?? LAST, right.dueOn ?? LAST) || newestFirst(left, right);
    case 'title':
      return (left, right) => left.title.localeCompare(right.title);
  }
}

function positionIn(task: Task, projectId: string | null): number {
  return task.placements.find((placement) => placement.projectId === projectId)?.position ?? 0;
}

function rankOf(priority: Priority): number {
  return priority === 0 ? 5 : priority;
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
