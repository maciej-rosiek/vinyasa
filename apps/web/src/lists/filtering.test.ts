import type { Task } from '@vinyasa/core';
import { describe, expect, test } from 'vite-plus/test';
import { inDays } from '../ui/dates.ts';
import { PROJECT_DISPLAY, parseDisplay } from './display.ts';
import type { Display } from './display.ts';
import { visibleTasks } from './filtering.ts';
import { ME, OVERDUE, containing, lastDays, nextDays, rangeOf } from './filters.ts';
import type { Condition, Filter } from './filters.ts';

const CONTEXT = { projectId: null, userId: 'ada', properties: new Map() };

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
