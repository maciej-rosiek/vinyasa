import { isClosed, stageOf } from '@vinyasa/core';
import type { Task } from '@vinyasa/core';
import { calendarPeriod, dayOf, inDays } from './dates.ts';
import type { Display } from './display.ts';
import { ANY, CLOSED, ME, NONE, OPEN, OVERDUE, TODAY, conditionsIn, isGroup, otherMatch, tokenOf } from './filters.ts';
import type { Condition, Filter, FilterField, Match, Range } from './filters.ts';
import { isPropertyField, valueOf } from './properties.ts';
import type { ListContext } from './properties.ts';
import { statusOf } from './statuses.ts';

type Test = (task: Task) => boolean;
type FieldKind = 'choice' | 'day' | 'number' | 'text';

const WEEK_MS = 7 * 86_400_000;
const LATEST_DAY = '9999-12-31';

export interface VisibleTasks {
  tasks: Task[];
  hiddenClosed: Task[];
}

export function visibleTasks(tasks: Task[], display: Display, context: ListContext): VisibleTasks {
  const passes = testOf(display.filters, context);
  const isWanted = wantsClosed(display.filters, context);
  const weekAgo = new Date(Date.now() - WEEK_MS).toISOString();
  const isHidden: Test = (task) => {
    if (display.closed === 'all' || !isClosed(statusOf(task, context.projectId).kind)) {
      return false;
    }
    const isRecent = (task.completedAt ?? task.updatedAt) > weekAgo;
    return (display.closed === 'none' || !isRecent) && !isWanted(task);
  };
  const found = tasks.filter((task) => (display.subIssues !== 'hidden' || task.parentId === null) && passes(task));
  return { tasks: found.filter((task) => !isHidden(task)), hiddenClosed: found.filter(isHidden) };
}

export function fieldKind(field: FilterField, { properties }: Pick<ListContext, 'properties'>): FieldKind {
  switch (field) {
    case 'due':
    case 'start':
    case 'created':
    case 'updated':
    case 'completed':
      return 'day';
    case 'estimate':
      return 'number';
    case 'title':
      return 'text';
    case 'status':
    case 'assignee':
    case 'priority':
    case 'label':
    case 'project':
    case 'creator':
    case 'pullRequest':
      return 'choice';
    default:
      switch (properties.get(field)?.type) {
        case 'date':
          return 'day';
        case 'number':
          return 'number';
        case 'text':
        case 'readOnly':
          return 'text';
        default:
          return 'choice';
      }
  }
}

export function hasManyValues(field: FilterField, { properties }: ListContext): boolean {
  const type = isPropertyField(field) ? properties.get(field)?.type : undefined;
  return field === 'label' || field === 'project' || field === 'pullRequest' || type === 'multiSelect' || type === 'people';
}

function wantsClosed(filter: Filter, context: ListContext): Test {
  const tests = conditionsIn(filter)
    .filter(({ field, operator }) => (field === 'status' || field === 'completed') && operator !== 'isNot')
    .map((condition) => conditionTest(condition, context));
  return (task) => tests.some((test) => test(task));
}

function testOf({ match, rules }: Filter, context: ListContext): Test {
  return combined(
    match,
    rules.map((rule) =>
      isGroup(rule)
        ? combined(
            otherMatch(match),
            rule.conditions.map((condition) => conditionTest(condition, context)),
          )
        : conditionTest(rule, context),
    ),
  );
}

function combined(match: Match, tests: Test[]): Test {
  if (tests.length === 0) {
    return () => true;
  }
  return match === 'all' ? (task) => tests.every((test) => test(task)) : (task) => tests.some((test) => test(task));
}

function conditionTest({ field, operator, values }: Condition, context: ListContext): Test {
  const tests = values.map((value) => valueTest(field, value, context));
  switch (operator) {
    case 'is':
      return (task) => tests.some((test) => test(task));
    case 'isNot':
      return (task) => !tests.some((test) => test(task));
    case 'hasAll':
      return (task) => tests.every((test) => test(task));
  }
}

function valueTest(field: FilterField, value: string, context: ListContext): Test {
  switch (fieldKind(field, context)) {
    case 'day':
      return dayTest(field, value, context);
    case 'number':
      return numberTest(field, value, context);
    case 'text':
      return textTest(field, value, context);
    case 'choice': {
      const tests = (value === ME ? [...context.userIds] : [value]).map((choice) => choiceTest(field, choice, context));
      return (task) => tests.some((test) => test(task));
    }
  }
}

function dayTest(field: FilterField, value: string, context: ListContext): Test {
  const read = dayReader(field, context);
  const token = tokenOf(value);
  const today = inDays(0);
  const within =
    ({ from, to }: Range): Test =>
    (task) => {
      const day = read(task);
      return day !== null && day >= from && day <= (to === '' ? LATEST_DAY : to);
    };
  switch (token.kind) {
    case 'next':
      return within({ from: today, to: inDays(token.days) });
    case 'last':
      return within({ from: inDays(-token.days), to: today });
    case 'period':
      return within(calendarPeriod(token.unit, token.offset));
    case 'range':
      return within(token.range);
    default:
      break;
  }
  switch (value) {
    case OVERDUE:
      return (task) => {
        const day = read(task);
        return day !== null && day < today && !isClosed(statusOf(task, context.projectId).kind);
      };
    case TODAY:
      return (task) => read(task) === today;
    case ANY:
      return (task) => read(task) !== null;
    default:
      return (task) => read(task) === (value === NONE ? null : value);
  }
}

function dayReader(field: FilterField, context: ListContext): (task: Task) => string | null {
  const readInstant = (read: (task: Task) => string | null) => {
    return (task: Task) => {
      const instant = read(task);
      return instant === null ? null : dayOf(instant);
    };
  };
  switch (field) {
    case 'due':
      return ({ dueOn }) => dueOn;
    case 'start':
      return ({ startOn }) => startOn;
    case 'created':
      return readInstant(({ createdAt }) => createdAt);
    case 'updated':
      return readInstant(({ updatedAt }) => updatedAt);
    case 'completed':
      return readInstant(({ completedAt }) => completedAt);
    default:
      return (task) => textOf(task, field, context);
  }
}

function numberTest(field: FilterField, value: string, context: ListContext): Test {
  const read = (task: Task): number | null => {
    if (field === 'estimate') {
      return task.estimate;
    }
    const text = textOf(task, field, context);
    return text === null ? null : Number(text);
  };
  const token = tokenOf(value);
  if (token.kind === 'range') {
    const from = token.range.from === '' ? -Infinity : Number(token.range.from);
    const to = token.range.to === '' ? Infinity : Number(token.range.to);
    return (task) => {
      const found = read(task);
      return found !== null && found >= from && found <= to;
    };
  }
  switch (value) {
    case ANY:
      return (task) => read(task) !== null;
    case NONE:
      return (task) => read(task) === null;
    default:
      return (task) => read(task) === Number(value);
  }
}

function textTest(field: FilterField, value: string, context: ListContext): Test {
  const read = (task: Task) => (field === 'title' ? task.title : textOf(task, field, context));
  const token = tokenOf(value);
  if (token.kind === 'text') {
    const wanted = token.text.toLowerCase();
    return (task) => read(task)?.toLowerCase().includes(wanted) === true;
  }
  return (task) => (read(task) === null) === (value === NONE);
}

function textOf(task: Task, field: FilterField, { properties }: ListContext): string | null {
  const property = isPropertyField(field) ? properties.get(field) : undefined;
  const value = property ? valueOf(task, property) : null;
  return value === null ? null : String(value);
}

function choiceTest(field: FilterField, value: string, context: ListContext): Test {
  const { projectId } = context;
  const isNone = value === NONE;
  switch (field) {
    case 'status':
      return (task) => {
        const { id, kind } = statusOf(task, projectId);
        if (value === OPEN || value === CLOSED) {
          return isClosed(kind) === (value === CLOSED);
        }
        return (projectId === null ? kind : id) === value;
      };
    case 'assignee':
      return ({ assigneeId }) => (assigneeId ?? NONE) === value;
    case 'creator':
      return ({ creatorId }) => (creatorId ?? NONE) === value;
    case 'priority':
      return ({ priority }) => String(priority) === value;
    case 'label':
      return ({ labelIds }) => (isNone ? labelIds.length === 0 : labelIds.includes(value));
    case 'pullRequest':
      return ({ id }) => {
        const pullRequests = context.pullRequestsOf?.(id) ?? [];
        return isNone ? pullRequests.length === 0 : pullRequests.some((found) => value === ANY || stageOf(found) === value);
      };
    case 'project':
      return ({ placements }) => (isNone ? placements.length === 0 : placements.some((placement) => placement.projectId === value));
    default:
      return propertyChoiceTest(field, value, context);
  }
}

function propertyChoiceTest(field: FilterField, value: string, { properties }: ListContext): Test {
  const property = isPropertyField(field) ? properties.get(field) : undefined;
  return (task) => {
    const chosen = property ? valueOf(task, property) : null;
    if (chosen === null) {
      return value === NONE;
    }
    return value === ANY || (Array.isArray(chosen) ? chosen.includes(value) : String(chosen) === value);
  };
}
