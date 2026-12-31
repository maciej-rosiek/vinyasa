import type { Task } from '@vinyasa/core';
import type { Display, Ordering } from './display.ts';
import { valueOf } from './properties.ts';
import type { ListContext, PropertyField } from './properties.ts';
import type { Records } from './records.ts';
import { KIND_ORDER, positionIn, statusOf } from './statuses.ts';

type SortKey = string | number | null;
type Comparison = (left: Task, right: Task) => number;

const NEWEST_FIRST: readonly Ordering[] = ['updated', 'created'];
const collator = new Intl.Collator();

export function isNewestFirst(orderBy: Ordering): boolean {
  return NEWEST_FIRST.includes(orderBy);
}

export function comparisonOf(display: Display, context: ListContext, records: Records): Comparison {
  const { orderBy, isReversed, thenBy, isThenReversed } = display;
  const first = comparisonBy(orderBy, isReversed, context, records);
  const second =
    thenBy === null || thenBy === orderBy
      ? (left: Task, right: Task) => compareTies(orderBy, left, right)
      : comparisonBy(thenBy, isThenReversed, context, records);
  return (left, right) => first(left, right) || second(left, right) || compareAge(left, right);
}

export function groupComparisonOf(display: Display, context: ListContext, records: Records): Comparison {
  const { orderBy, isReversed, thenBy, isThenReversed } = display;
  const first = comparisonBy(orderBy, isReversed, context, records);
  const second = thenBy === null ? () => 0 : comparisonBy(thenBy, isThenReversed, context, records);
  return (left, right) => first(left, right) || second(left, right);
}

function comparisonBy(orderBy: Ordering, isReversed: boolean, context: ListContext, records: Records): Comparison {
  const keys = new Map<string, SortKey>();
  const read = sortKeyOf(orderBy, context, records);
  const keyOf = (task: Task): SortKey => {
    const known = keys.get(task.id);
    if (known !== undefined) {
      return known;
    }
    const key = read(task);
    keys.set(task.id, key);
    return key;
  };
  const direction = (orderBy !== 'manual' && isReversed) !== isNewestFirst(orderBy) ? -1 : 1;
  return (left, right) => compareKeys(keyOf(left), keyOf(right), direction);
}

function compareKeys(left: SortKey, right: SortKey, direction: number): number {
  if (left === null || right === null) {
    return left === right ? 0 : left === null ? 1 : -1;
  }
  if (typeof left === 'number' && typeof right === 'number') {
    return (left - right) * direction;
  }
  return collator.compare(String(left), String(right)) * direction;
}

function compareTies(orderBy: Ordering, left: Task, right: Task): number {
  return orderBy === 'priority' ? compareKeys(dayKey(left.dueOn), dayKey(right.dueOn), 1) : 0;
}

function compareAge(left: Task, right: Task): number {
  return Date.parse(right.createdAt) - Date.parse(left.createdAt);
}

function dayKey(day: string | null): number | null {
  return day === null ? null : Date.parse(day);
}

function sortKeyOf(orderBy: Ordering, context: ListContext, records: Records): (task: Task) => SortKey {
  const { projectId } = context;
  const nameOf = (userId: string | null) => (userId === null ? null : (records.get('user', userId)?.name ?? null));
  switch (orderBy) {
    case 'manual':
      return (task) => positionIn(task, projectId);
    case 'priority':
      return ({ priority }) => (priority === 0 ? null : priority);
    case 'updated':
      return ({ updatedAt }) => Date.parse(updatedAt);
    case 'created':
      return ({ createdAt }) => Date.parse(createdAt);
    case 'due':
      return ({ dueOn }) => dayKey(dueOn);
    case 'start':
      return ({ startOn }) => dayKey(startOn);
    case 'title':
      return ({ title }) => title;
    case 'estimate':
      return ({ estimate }) => estimate;
    case 'assignee':
      return ({ assigneeId }) => nameOf(assigneeId);
    case 'status': {
      const statuses = projectId === null ? [] : (records.get('project', projectId)?.statuses ?? []);
      return (task) => {
        const status = statusOf(task, projectId);
        return projectId === null ? KIND_ORDER.indexOf(status.kind) : statuses.findIndex(({ id }) => id === status.id);
      };
    }
    default:
      return propertyKeyOf(orderBy, context, nameOf);
  }
}

function propertyKeyOf(
  field: PropertyField,
  { properties }: ListContext,
  nameOf: (userId: string) => string | null,
): (task: Task) => SortKey {
  const property = properties.get(field);
  if (!property) {
    return () => null;
  }
  return (task) => {
    const value = valueOf(task, property);
    const first = Array.isArray(value) ? (value[0] ?? null) : value;
    if (first === null || typeof first === 'number') {
      return first;
    }
    switch (property.type) {
      case 'select':
      case 'multiSelect':
        return property.options.findIndex(({ id }) => id === first);
      case 'people':
        return nameOf(first);
      case 'date':
        return dayKey(first);
      default:
        return first;
    }
  };
}
