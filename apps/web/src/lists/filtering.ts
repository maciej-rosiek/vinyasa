import { isClosed } from '@vinyasa/core';
import type { Task } from '@vinyasa/core';
import { statusOf } from '../tasks/statuses.ts';
import { inDays } from '../ui/dates.ts';
import type { Display, Filter } from './display.ts';

const WEEK_MS = 7 * 86_400_000;
const NONE = 'none';

export function visibleTasks(tasks: Task[], display: Display, projectId: string | null): Task[] {
  const weekAgo = new Date(Date.now() - WEEK_MS).toISOString();
  return tasks.filter((task) => {
    if (!display.subIssues && task.parentId !== null) {
      return false;
    }
    if (display.closed !== 'all' && isClosed(statusOf(task, projectId).kind)) {
      const isRecent = task.completedAt === null || task.completedAt > weekAgo;
      if (display.closed === 'none' || !isRecent) {
        return false;
      }
    }
    return display.filters.every((filter) => passes(task, filter, projectId));
  });
}

function passes(task: Task, { field, values, isNegated }: Filter, projectId: string | null): boolean {
  if (values.length === 0) {
    return true;
  }
  return valuesOf(task, field, projectId).some((value) => values.includes(value)) !== isNegated;
}

function valuesOf(task: Task, field: Filter['field'], projectId: string | null): string[] {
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
      return dueValues(task.dueOn);
  }
}

function dueValues(dueOn: string | null): string[] {
  if (dueOn === null) {
    return [NONE];
  }
  const today = inDays(0);
  return [dueOn < today ? 'overdue' : '', dueOn === today ? 'today' : '', dueOn >= today && dueOn <= inDays(7) ? 'week' : '', 'any'];
}
