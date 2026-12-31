import type { Task } from '@vinyasa/core';
import { dayLabel } from './dates.ts';
import type { Display } from './display.ts';
import { PRIORITY_LABEL, matches } from './labels.ts';
import { MAX_DEPTH, hasListedAncestor } from './nesting.ts';
import { optionIdsOf, valueOf } from './properties.ts';
import type { ListContext } from './properties.ts';
import type { Records } from './records.ts';
import { statusOf } from './statuses.ts';

export interface SearchMatches {
  matchedIds: ReadonlySet<string>;
  shownBelowIds: ReadonlySet<string>;
}

export function searchTasks(
  tasks: Task[],
  query: string,
  { subIssues, layout }: Display,
  context: ListContext,
  records: Records,
): { tasks: Task[]; found: SearchMatches } {
  const matchedIds = new Set<string>();
  const shownBelowIds = new Set<string>();
  const listedIds = new Set(tasks.map(({ id }) => id));
  const isNested = subIssues === 'nested' && layout !== 'board';
  const isMatch = (task: Task) => {
    const isFound = matches(textOf(task, context, records), query);
    if (isFound) {
      matchedIds.add(task.id);
    }
    return isFound;
  };
  const hasMatchBelow = (parent: Task, depth: number): boolean => {
    if (parent.childCount === 0 || depth === MAX_DEPTH) {
      return false;
    }
    const shown = records
      .childrenOf(parent.id)
      .filter((child) => isNested || !listedIds.has(child.id))
      .filter((child) => [isMatch(child), hasMatchBelow(child, depth + 1)].includes(true));
    shown.forEach(({ id }) => shownBelowIds.add(id));
    return shown.length > 0;
  };
  const kept = tasks
    .filter((task) => !isNested || !hasListedAncestor(records, task, listedIds))
    .filter((task) => [isMatch(task), subIssues !== 'hidden' && hasMatchBelow(task, 0)].includes(true));
  return { tasks: kept, found: { matchedIds, shownBelowIds } };
}

function textOf(task: Task, { projectId, properties }: ListContext, records: Records): string {
  const nameOf = (userId: string | null) => (userId === null ? '' : (records.get('user', userId)?.name ?? ''));
  const values = [...properties.values()].flatMap((property) => {
    const value = valueOf(task, property);
    switch (property.type) {
      case 'select':
      case 'multiSelect': {
        const chosen = optionIdsOf(task, property);
        return property.options.filter(({ id }) => chosen.includes(id)).map(({ name }) => name);
      }
      case 'people':
        return Array.isArray(value) ? value.map(nameOf) : [];
      case 'date':
        return value === null ? [] : [dayLabel(String(value))];
      default:
        return value === null ? [] : [String(value)];
    }
  });
  return [
    task.key ?? '',
    task.title,
    statusOf(task, projectId).name,
    task.priority === 0 ? '' : PRIORITY_LABEL[task.priority],
    nameOf(task.assigneeId),
    task.dueOn === null ? '' : dayLabel(task.dueOn),
    ...task.labelIds.map((id) => records.get('label', id)?.name ?? ''),
    ...(projectId === null ? task.placements.map((placement) => records.get('project', placement.projectId)?.name ?? '') : []),
    ...values,
  ].join('\n');
}
