import { isClosed } from '@vinyasa/core';
import type { Priority, Property, PropertyOption, Status, StatusKind, Task } from '@vinyasa/core';
import { inDays } from './dates.ts';
import type { Display, Grouping } from './display.ts';
import { PRIORITY_LABEL, STATUS_KIND_LABEL, byName } from './labels.ts';
import { comparisonOf, groupComparisonOf } from './ordering.ts';
import { optionIdsOf } from './properties.ts';
import type { ListContext } from './properties.ts';
import type { Records } from './records.ts';
import { KIND_ORDER, progressOf, statusOf } from './statuses.ts';

export type GroupValue =
  | { field: 'status'; status: Status; progress: number }
  | { field: 'kind'; kind: StatusKind }
  | { field: 'assignee'; userId: string | null }
  | { field: 'priority'; priority: Priority }
  | { field: 'project'; projectId: string | null }
  | { field: 'label'; labelId: string | null }
  | { field: 'property'; property: Property; option: PropertyOption | null }
  | { field: 'due' }
  | { field: 'none' };

export interface TaskGroup {
  id: string;
  label: string;
  value: GroupValue;
  tasks: Task[];
  subgroups: TaskGroup[];
}

type Level = Pick<Display, 'layout'> & { groupBy: Grouping };

const GROUPINGS_WITHOUT_ORDER: readonly Grouping[] = ['assignee', 'project', 'label'];
const PRIORITIES: Priority[] = [1, 2, 3, 4, 0];
const DUE_LABELS = {
  overdue: 'Overdue',
  today: 'Today',
  soon: 'Next 7 days',
  later: 'Later',
  past: 'Completed, was due earlier',
  none: 'No due date',
};

export function groupTasks(tasks: Task[], display: Display, context: ListContext, records: Records): TaskGroup[] {
  const { layout, subGroupBy } = display;
  const split = (own: Task[], groupBy: Grouping) =>
    inOrderOf(display, groupBy, splitInto(own, { layout, groupBy }, context, records), groupComparisonOf(display, context, records));
  const groups = split(tasks.toSorted(comparisonOf(display, context, records)), display.groupBy).filter(
    (group) => group.tasks.length > 0 || display.emptyGroups || showsEveryColumn(display),
  );
  if (!hasSubgroups(display)) {
    return groups;
  }
  return groups.map((group) => ({
    ...group,
    subgroups: split(group.tasks, subGroupBy)
      .filter((subgroup) => subgroup.tasks.length > 0)
      .map((subgroup) => ({ ...subgroup, id: `${group.id}/${subgroup.id}` })),
  }));
}

function inOrderOf(
  { layout, orderBy, isReversed }: Display,
  groupBy: Grouping,
  groups: TaskGroup[],
  compare: (left: Task, right: Task) => number,
): TaskGroup[] {
  const isOrdered = GROUPINGS_WITHOUT_ORDER.includes(groupBy) || orderBy === groupBy;
  if (layout === 'board' || orderBy === 'manual' || !isOrdered) {
    return groups;
  }
  const isLast = ({ id }: TaskGroup) => id === 'none';
  return groups.toSorted((left, right) => {
    const [first] = left.tasks;
    const [second] = right.tasks;
    if (!first || !second) {
      return Number(!first) - Number(!second);
    }
    if (isLast(left) || isLast(right)) {
      return Number(isLast(left)) - Number(isLast(right));
    }
    return orderBy === 'title' ? left.label.localeCompare(right.label) * (isReversed ? -1 : 1) : compare(first, second);
  });
}

export function showsEveryColumn({ layout, groupBy }: Display): boolean {
  return layout === 'board' && (groupBy === 'status' || groupBy === 'priority');
}

export function hasSubgroups({ groupBy, subGroupBy }: Display): boolean {
  return groupBy !== 'none' && subGroupBy !== 'none' && subGroupBy !== groupBy;
}

export function leavesOf(groups: TaskGroup[]): TaskGroup[] {
  return groups.flatMap((group) => (group.subgroups.length > 0 ? group.subgroups : [group]));
}

export function groupPath(groups: TaskGroup[], id: string): TaskGroup[] {
  for (const group of groups) {
    const subgroup = group.subgroups.find((candidate) => candidate.id === id);
    if (group.id === id || subgroup) {
      return subgroup ? [group, subgroup] : [group];
    }
  }
  return [];
}

function splitInto(tasks: Task[], level: Level, context: ListContext, records: Records): TaskGroup[] {
  const groups = emptyGroups(level, context, records);
  const byId = new Map(groups.map((group) => [group.id, group]));
  for (const task of tasks) {
    for (const id of groupIdsOf(task, level, context)) {
      byId.get(id)?.tasks.push(task);
    }
  }
  return groups;
}

function emptyGroups({ groupBy, layout }: Level, { projectId, properties }: ListContext, records: Records): TaskGroup[] {
  const group = (id: string, label: string, value: GroupValue): TaskGroup => ({ id, label, value, tasks: [], subgroups: [] });
  switch (groupBy) {
    case 'status': {
      const statuses = projectId === null ? null : (records.get('project', projectId)?.statuses ?? []);
      if (statuses === null) {
        return KIND_ORDER.map((kind) => group(kind, STATUS_KIND_LABEL[kind], { field: 'kind', kind }));
      }
      const ordered =
        layout === 'board' ? statuses : statuses.toSorted((left, right) => KIND_ORDER.indexOf(left.kind) - KIND_ORDER.indexOf(right.kind));
      return ordered.map((status) => group(status.id, status.name, { field: 'status', status, progress: progressOf(status, statuses) }));
    }
    case 'assignee':
      return [
        ...records
          .all('user')
          .toSorted(byName)
          .map(({ id, name }) => group(id, name, { field: 'assignee', userId: id })),
        group('none', 'No assignee', { field: 'assignee', userId: null }),
      ];
    case 'priority':
      return PRIORITIES.map((priority) => group(String(priority), PRIORITY_LABEL[priority], { field: 'priority', priority }));
    case 'project':
      return [
        ...records
          .all('project')
          .toSorted(byName)
          .map(({ id, name }) => group(id, name, { field: 'project', projectId: id })),
        group('none', 'No project', { field: 'project', projectId: null }),
      ];
    case 'label':
      return [
        ...records
          .all('label')
          .toSorted(byName)
          .map(({ id, name }) => group(id, name, { field: 'label', labelId: id })),
        group('none', 'No label', { field: 'label', labelId: null }),
      ];
    case 'due':
      return Object.entries(DUE_LABELS).map(([id, label]) => group(id, label, { field: 'due' }));
    case 'none':
      return [group('all', 'All issues', { field: 'none' })];
    default: {
      const property = properties.get(groupBy);
      return property
        ? [
            ...property.options.map((option) => group(option.id, option.name, { field: 'property', property, option })),
            group('none', `No ${property.name}`, { field: 'property', property, option: null }),
          ]
        : [group('none', 'All issues', { field: 'none' })];
    }
  }
}

function groupIdsOf(task: Task, { groupBy }: Level, { projectId, properties }: ListContext): string[] {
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
    case 'due':
      return [dueGroupOf(task, projectId)];
    case 'none':
      return ['all'];
    default: {
      const property = properties.get(groupBy);
      const optionIds = property ? optionIdsOf(task, property) : [];
      return optionIds.length === 0 ? ['none'] : optionIds;
    }
  }
}

function dueGroupOf(task: Task, projectId: string | null): keyof typeof DUE_LABELS {
  const today = inDays(0);
  if (task.dueOn === null) {
    return 'none';
  }
  if (task.dueOn < today) {
    return isClosed(statusOf(task, projectId).kind) ? 'past' : 'overdue';
  }
  if (task.dueOn === today) {
    return 'today';
  }
  return task.dueOn <= inDays(7) ? 'soon' : 'later';
}
