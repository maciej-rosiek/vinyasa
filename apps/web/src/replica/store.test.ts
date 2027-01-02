import type { RecordLine, Task } from '@vinyasa/core';
import { beforeEach, describe, expect, test } from 'vite-plus/test';
import { Store } from './store.ts';

const PROJECT = 'project-1';
const WORKSPACE = 'asana:1';
const OTHER_WORKSPACE = 'vinyasa:2';

let store: Store;

beforeEach(() => {
  store = new Store({
    userIds: new Map([
      [WORKSPACE, 'ada'],
      [OTHER_WORKSPACE, 'ada-2'],
    ]),
    userName: 'Ada',
  });
  store.receive([projectLine(1), taskLine('task-1', 2, { title: 'Draw the map' })], WORKSPACE);
});

describe('the local store', () => {
  test('shows a change at once, and the answer of the server replaces it', () => {
    // given
    store.begin([
      { workspace: WORKSPACE, id: 'command-1', command: { type: 'updateTask', taskId: 'task-1', changes: { title: 'Draw a better map' } } },
    ]);
    const shown = store.get('task', 'task-1')?.title;

    // when
    store.settle('command-1', [taskLine('task-1', 3, { title: 'Draw a better map', priority: 2 })], null);

    // then
    expect(shown).toBe('Draw a better map');
    expect(store.get('task', 'task-1')).toMatchObject({ title: 'Draw a better map', priority: 2 });
  });

  test('takes a refused change back and keeps the ones that still wait', () => {
    // given
    store.begin([
      { workspace: WORKSPACE, id: 'command-1', command: { type: 'updateTask', taskId: 'task-1', changes: { title: 'Refused' } } },
      { workspace: WORKSPACE, id: 'command-2', command: { type: 'updateTask', taskId: 'task-1', changes: { priority: 1 } } },
    ]);

    // when
    store.settle('command-1', [], null);

    // then
    expect(store.get('task', 'task-1')).toMatchObject({ title: 'Draw the map', priority: 1 });
  });

  test('moves waiting changes of a new issue to the id that Asana gave it', () => {
    // given
    store.begin([
      { workspace: WORKSPACE, id: 'command-1', command: creating('new-1') },
      { workspace: WORKSPACE, id: 'command-2', command: { type: 'updateTask', taskId: 'new-1', changes: { priority: 1 } } },
    ]);

    // when
    store.settle('command-1', [taskLine('task-2', 5, { title: 'Sail' })], { temporaryId: 'new-1', id: 'task-2' });

    // then
    expect(store.get('task', 'new-1')).toMatchObject({ id: 'task-2', title: 'Sail', priority: 1 });
    expect(store.pending[0]?.command).toMatchObject({ taskId: 'task-2' });
    expect(
      store
        .tasksIn(PROJECT)
        .map(({ id }) => id)
        .toSorted(),
    ).toEqual(['task-1', 'task-2']);
  });

  test('ignores an answer that is older than what it has', () => {
    // when
    store.receive([taskLine('task-1', 1, { title: 'Old title' })], WORKSPACE);

    // then
    expect(store.get('task', 'task-1')?.title).toBe('Draw the map');
  });

  test('keeps the records of two workspaces apart, with their own revisions', () => {
    // given
    store.receive([taskLine('task-9', 900, { title: 'Of the other workspace' }), personLine('grace', 900)], OTHER_WORKSPACE);

    // when
    store.receive([personLine('grace', 5)], WORKSPACE);
    store.receive([{ kind: 'user', id: 'grace', revision: 901, data: null }], OTHER_WORKSPACE);
    store.begin([{ workspace: OTHER_WORKSPACE, id: 'command-1', command: { ...creating('new-1'), projectId: null } }]);

    // then
    expect(store.get('user', 'grace')).toBeDefined();
    expect(store.isIn(OTHER_WORKSPACE, 'user', 'grace')).toBe(false);
    expect(store.workspaceOf('task', 'task-9')).toBe(OTHER_WORKSPACE);
    expect(store.workspaceOf('task', 'new-1')).toBe(OTHER_WORKSPACE);
    expect(store.get('task', 'new-1')?.creatorId).toBe('ada-2');
  });
});

function personLine(id: string, revision: number): RecordLine {
  return { kind: 'user', id, revision, data: { id, name: id, email: null, photo: null } };
}

function creating(taskId: string) {
  return {
    type: 'createTask' as const,
    taskId,
    projectId: PROJECT,
    statusId: 'todo',
    parentId: null,
    title: 'Sail',
    description: null,
    assigneeId: null,
    priority: 0 as const,
    estimate: null,
    dueOn: null,
    labelIds: [],
  };
}

function projectLine(revision: number): RecordLine {
  return {
    kind: 'project',
    id: PROJECT,
    revision,
    data: {
      id: PROJECT,
      teamId: null,
      name: 'Roadmap',
      color: '#000000',
      ownerId: null,
      memberIds: [],
      startOn: null,
      dueOn: null,
      health: null,
      url: '',
      statuses: [{ id: 'todo', name: 'Todo', kind: 'unstarted' }],
      properties: [],
      priorities: [],
      statusField: null,
      hasEstimate: false,
      settings: [],
      loaded: true,
    },
  };
}

function taskLine(id: string, revision: number, changes: Partial<Task>): RecordLine {
  const createdAt = '2027-01-01T00:00:00.000Z';
  const data: Task = {
    id,
    key: null,
    title: '',
    statusKind: 'unstarted',
    placements: [{ projectId: PROJECT, statusId: 'todo', statusName: 'Todo', statusKind: 'unstarted', position: 1 }],
    priority: 0,
    estimate: null,
    labelIds: [],
    assigneeId: null,
    creatorId: null,
    subscriberIds: [],
    startOn: null,
    dueOn: null,
    parentId: null,
    childCount: 0,
    childPosition: null,
    createdAt,
    updatedAt: createdAt,
    completedAt: null,
    properties: {},
    url: '',
    ...changes,
  };
  return { kind: 'task', id, revision, data };
}
