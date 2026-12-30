import { isClosed } from '@vinyasa/core';
import type { Task } from '@vinyasa/core';
import { statusOf } from '../tasks/statuses.ts';
import { inDays } from '../ui/dates.ts';
import type { Display, Filter } from './display.ts';
import { valueOf } from './properties.ts';
import type { ListContext, PropertyField } from './properties.ts';

export const ME = 'me';
export const ANY = 'any';

const WEEK_MS = 7 * 86_400_000;
const NONE = 'none';

export function visibleTasks(tasks: Task[], display: Display, context: ListContext): Task[] {
  const weekAgo = new Date(Date.now() - WEEK_MS).toISOString();
  const filters = display.filters.map((filter) => ({
    ...filter,
    values: filter.values.map((value) => (value === ME ? context.userId : value)),
  }));
  return tasks.filter((task) => {
    if (!display.subIssues && task.parentId !== null) {
      return false;
    }
    if (display.closed !== 'all' && isClosed(statusOf(task, context.projectId).kind)) {
      const isRecent = task.completedAt === null || task.completedAt > weekAgo;
      if (display.closed === 'none' || !isRecent) {
        return false;
      }
    }
    return filters.every((filter) => passes(task, filter, context));
  });
}

function passes(task: Task, { field, values, isNegated }: Filter, context: ListContext): boolean {
  if (values.length === 0) {
    return true;
  }
  return valuesOf(task, field, context).some((value) => values.includes(value)) !== isNegated;
}

function valuesOf(task: Task, field: Filter['field'], context: ListContext): string[] {
  const { projectId } = context;
  switch (field) {
    case 'status': {
      const status = statusOf(task, projectId);
      return [projectId === null ? status.kind : status.id];
    }
    case 'assignee':
      return [task.assigneeId ?? NONE];
    case 'creator':
      return [task.creatorId ?? NONE];
    case 'priority':
      return [String(task.priority)];
    case 'label':
      return task.labelIds.length === 0 ? [NONE] : task.labelIds;
    case 'project':
      return task.placements.length === 0 ? [NONE] : task.placements.map((placement) => placement.projectId);
    case 'due':
      return dayValues(task.dueOn);
    default:
      return propertyValues(task, field, context);
  }
}

function propertyValues(task: Task, field: PropertyField, { properties }: ListContext): string[] {
  const property = properties.get(field);
  const value = property ? valueOf(task, property) : null;
  if (value === null) {
    return [NONE];
  }
  if (property?.type === 'date') {
    return dayValues(String(value));
  }
  return [...(Array.isArray(value) ? value : [String(value)]), ANY];
}

function dayValues(day: string | null): string[] {
  if (day === null) {
    return [NONE];
  }
  const today = inDays(0);
  return [day < today ? 'overdue' : '', day === today ? 'today' : '', day >= today && day <= inDays(7) ? 'week' : '', ANY];
}
