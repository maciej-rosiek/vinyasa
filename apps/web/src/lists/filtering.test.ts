import type { Task } from '@vinyasa/core';
import {
  ME,
  OVERDUE,
  PROJECT_DISPLAY,
  containing,
  inDays,
  lastDays,
  nextDays,
  parseDisplay,
  period,
  rangeOf,
  groupTasks,
  toDay,
  visibleTasks,
  withOtherJoiner,
  withOtherJoinerInGroup,
} from '@vinyasa/lists';
import type { Condition, Display, Filter, FilterField, ListContext } from '@vinyasa/lists';
import { describe, expect, test } from 'vite-plus/test';
import { Store } from '../replica/store.ts';
import { typedValueOptions } from './typed-values.ts';

const CONTEXT: ListContext = {
  projectId: null,
  userIds: new Set(['ada']),
  properties: new Map(),
  keyFields: [],
  statusLabel: 'Status',
  pullRequestsOf: null,
};

const TASKS = [
  task('urgent', { priority: 1, assigneeId: 'ada', dueOn: inDays(3), estimate: 8 }),
  task('free bug', { labelIds: ['bug'], dueOn: inDays(-2), estimate: 2 }),
  task('taken bug', { labelIds: ['bug', 'web'], assigneeId: 'tom', dueOn: inDays(20) }),
  task('old bug', { labelIds: ['bug'], statusKind: 'completed', completedAt: '2020-01-01T10:00:00.000Z', dueOn: '2020-01-01' }),
];

describe('the filter of a list', () => {
  test.each<[string, Filter, string[]]>([
    [
      'a group of conditions next to a condition',
      { match: 'any', rules: [is('priority', '1'), { conditions: [is('label', 'bug'), is('assignee', 'none')] }] },
      ['urgent', 'free bug'],
    ],
    [
      'one of two dates, for the person viewing',
      { match: 'all', rules: [is('due', OVERDUE, nextDays(7)), is('assignee', ME, 'none')] },
      ['urgent', 'free bug'],
    ],
    ['all of two labels', { match: 'all', rules: [{ field: 'label', operator: 'hasAll', values: ['bug', 'web'] }] }, ['taken bug']],
    [
      'a text in the title and a missing label',
      { match: 'all', rules: [is('title', containing('BUG')), { field: 'label', operator: 'isNot', values: ['web'] }] },
      ['free bug'],
    ],
    ['a number in a range', { match: 'all', rules: [is('estimate', rangeOf({ from: '3', to: '' }))] }, ['urgent']],
    ['a day in the past', { match: 'all', rules: [is('due', lastDays(5))] }, ['free bug']],
    ['the completed status, which brings back what is hidden', { match: 'all', rules: [is('status', 'completed')] }, ['old bug']],
  ])('finds %s', (_name, filters, expected) => {
    // given
    const display: Display = { ...PROJECT_DISPLAY, filters };

    // when
    const { tasks } = visibleTasks(TASKS, display, CONTEXT);

    // then
    expect(tasks.map(({ title }) => title)).toEqual(expected);
  });

  test.each<[string, FilterField, string]>([
    ['last 2 weeks', 'created', lastDays(14)],
    ['this month', 'due', period('month', 0)],
    ['20 dec', 'due', rangeOf({ from: nearestDay(12, 20), to: nearestDay(12, 20) })],
    ['> 3', 'estimate', rangeOf({ from: '3', to: '' })],
    ['3-8', 'estimate', rangeOf({ from: '3', to: '8' })],
  ])('understands "%s" typed for the field %s', (query, field, expected) => {
    // when
    const [first] = typedValueOptions(field, CONTEXT)?.(query) ?? [];

    // then
    expect(first?.id).toBe(expected);
  });

  test('changes one "or" to "and" and leaves the others alone', () => {
    // given
    const [mine, web, bug, urgent] = [is('assignee', ME), is('label', 'web'), is('label', 'bug'), is('priority', '1')];
    const plain: Filter = { match: 'any', rules: [mine, web, bug] };

    // when
    const grouped = withOtherJoiner(plain, 2);

    // then
    expect(grouped).toEqual({ match: 'all', rules: [{ conditions: [mine, web] }, bug] });
    expect(withOtherJoiner(grouped, 1)).toEqual(plain);
    expect(withOtherJoinerInGroup(grouped, 0, 1)).toEqual({ match: 'all', rules: [mine, web, bug] });
    expect(withOtherJoiner({ match: 'all', rules: [...grouped.rules, urgent] }, 2)).toEqual({
      match: 'all',
      rules: [{ conditions: [mine, web] }, { conditions: [bug, urgent] }],
    });
    expect(withOtherJoiner({ match: 'any', rules: [mine, web] }, 1)).toEqual({ match: 'all', rules: [mine, web] });
  });

  test('reads a filter that was saved before there were groups', () => {
    // given
    const { subGroupBy: _subGroupBy, thenBy: _thenBy, fields: _fields, ...older } = PROJECT_DISPLAY;
    const stored = JSON.stringify({ ...older, filters: [{ field: 'due', values: ['week'], isNegated: true }] });

    // when
    const display = parseDisplay(stored, PROJECT_DISPLAY);

    // then
    expect(display).toEqual({
      ...PROJECT_DISPLAY,
      filters: { match: 'all', rules: [{ field: 'due', operator: 'isNot', values: [nextDays(7)] }] },
    });
  });
});

test('the order of the issues is also the order of the groups of people, with nobody at the end', () => {
  // given
  const store = new Store({ userIds: new Map([['demo', 'ada']]), userName: 'ada' });
  store.receive(
    ['ada', 'grace', 'tom'].map((id) => ({ kind: 'user', id, revision: 1, data: { id, name: id, email: null, photo: null } })),
    'demo',
  );
  const updated = (title: string, assigneeId: string | null, day: number) =>
    task(title, { assigneeId, updatedAt: `2026-01-0${day}T10:00:00.000Z` });
  const tasks = [updated('old', 'ada', 1), updated('new', 'tom', 5), updated('newest', null, 9), updated('newer', 'grace', 6)];
  const display: Display = { ...PROJECT_DISPLAY, groupBy: 'assignee', orderBy: 'updated', emptyGroups: false };
  const labelsOf = (changes: Partial<Display>) => groupTasks(tasks, { ...display, ...changes }, CONTEXT, store).map(({ label }) => label);

  // when
  const newestFirst = labelsOf({});

  // then
  expect(newestFirst).toEqual(['grace', 'tom', 'ada', 'No assignee']);
  expect(labelsOf({ isReversed: true })).toEqual(['ada', 'tom', 'grace', 'No assignee']);
  expect(labelsOf({ layout: 'board' })).toEqual(['ada', 'grace', 'tom', 'No assignee']);
});

function nearestDay(month: number, day: number): string {
  const year = new Date().getFullYear();
  const [nearest = new Date()] = [year - 1, year, year + 1]
    .map((candidate) => new Date(candidate, month - 1, day))
    .toSorted((left, right) => Math.abs(left.getTime() - Date.now()) - Math.abs(right.getTime() - Date.now()));
  return toDay(nearest);
}

function is(field: Condition['field'], ...values: string[]): Condition {
  return { field, operator: 'is', values };
}

function task(title: string, changes: Partial<Task>): Task {
  return {
    id: title,
    key: null,
    title,
    statusKind: 'unstarted',
    completedAt: null,
    assigneeId: null,
    creatorId: 'ada',
    subscriberIds: [],
    priority: 0,
    estimate: null,
    dueOn: null,
    startOn: null,
    labelIds: [],
    parentId: null,
    childCount: 0,
    childPosition: null,
    placements: [],
    createdAt: '2026-01-01T10:00:00.000Z',
    updatedAt: '2026-01-01T10:00:00.000Z',
    properties: {},
    url: '',
    ...changes,
  };
}
