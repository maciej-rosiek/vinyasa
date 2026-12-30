import { plainDocument } from '@vinyasa/core';
import type { Command } from '@vinyasa/core';
import { expect, test } from 'vite-plus/test';
import { startHarness } from '../apps/server/src/testing/harness.ts';
import { smallWorld } from '../apps/server/src/testing/small-world.ts';
import { AsanaSpec } from './asana-spec.ts';

const STRICTER_THAN_THE_TEXT_OF_THE_SPEC = [
  'GET /events: /data/*/parent must be object',
  'POST /tasks: /data/custom_fields/* must be string',
  'PUT /tasks/{gid}: /data/custom_fields/* must be string',
];

test('every request to Asana, and every answer of the fake Asana, follows the OpenAPI spec of Asana', async () => {
  // given
  const spec = await AsanaSpec.load();
  const { world, ada, grace, roadmap, secret, priority } = smallWorld();
  const [todo, inProgress, done] = roadmap.sections.map(({ gid }) => gid);
  const first = world.createTask(ada.gid, { name: 'First', assigneeId: ada.gid }, { projectId: roadmap.gid });
  const second = world.createTask(ada.gid, { name: 'Second' }, { projectId: roadmap.gid });
  const [firstChild, secondChild] = ['One', 'Two'].map((name) => world.createTask(ada.gid, { name }, { parentId: first.gid }).gid);
  const harness = await startHarness(world);
  const client = await harness.signIn(ada.token);
  await client.join([roadmap.gid]);
  await client.until(() => client.read('task', first.gid) && client.read('task', second.gid), 'the tasks are there');
  world.addComment(grace.gid, first.gid, '<body>Hello</body>');
  const notification = await client.until(() => client.all('notification')[0], 'the notification is there');

  // when
  const commands: Command[] = [
    {
      type: 'createTask',
      taskId: 'new-1',
      projectId: roadmap.gid,
      statusId: inProgress ?? '',
      parentId: null,
      title: 'Third',
      description: plainDocument('Text'),
      assigneeId: grace.gid,
      priority: 1,
      estimate: 3,
      dueOn: '2027-02-02',
      labelIds: ['301'],
    },
    {
      type: 'updateTask',
      taskId: 'new-1',
      changes: {
        title: 'Third time',
        assigneeId: null,
        startOn: '2027-02-01',
        dueOn: '2027-02-03',
        priority: 0,
        estimate: null,
        properties: { [priority.gid]: '412' },
      },
    },
    { type: 'describeTask', taskId: 'new-1', body: plainDocument('Better text') },
    { type: 'placeTask', taskId: 'new-1', projectId: roadmap.gid, statusId: todo ?? '', beforeId: second.gid, afterId: null },
    { type: 'placeTask', taskId: 'new-1', projectId: roadmap.gid, statusId: done ?? '', beforeId: null, afterId: null },
    { type: 'placeSubIssue', taskId: secondChild ?? '', parentId: first.gid, beforeId: firstChild ?? '', afterId: null },
    { type: 'placeSubIssue', taskId: secondChild ?? '', parentId: first.gid, beforeId: null, afterId: firstChild ?? '' },
    { type: 'addToProject', taskId: 'new-1', projectId: secret.gid, statusId: secret.sections[0]?.gid ?? '' },
    { type: 'removeFromProject', taskId: 'new-1', projectId: secret.gid },
    { type: 'setLabel', taskId: 'new-1', labelId: '301', on: false },
    { type: 'setLabel', taskId: 'new-1', labelId: '301', on: true },
    { type: 'setSubscriber', taskId: 'new-1', userId: grace.gid, on: false },
    { type: 'setSubscriber', taskId: 'new-1', userId: grace.gid, on: true },
    { type: 'setBlockedBy', taskId: 'new-1', blockerId: first.gid, on: true },
    { type: 'setBlockedBy', taskId: 'new-1', blockerId: first.gid, on: false },
    { type: 'addComment', taskId: 'new-1', commentId: 'new-2', body: plainDocument('A comment') },
    { type: 'editComment', taskId: 'new-1', commentId: 'new-2', body: plainDocument('A better comment') },
    { type: 'deleteComment', taskId: 'new-1', commentId: 'new-2' },
    { type: 'markNotifications', notificationIds: [notification.id], read: true },
    { type: 'markNotifications', notificationIds: [notification.id], read: false },
    { type: 'deleteTask', taskId: 'new-1' },
  ];
  const outcomes = [];
  for (const command of commands) {
    outcomes.push(await client.run(command));
  }
  await client.request('/api/search?query=first');
  await harness.close();

  // then
  expect(outcomes.filter(({ ok }) => !ok)).toEqual([]);
  const problems = harness.asana.exchanges.flatMap((exchange) => spec.problemsOf(exchange));
  expect([...new Set(problems)].filter((problem) => !STRICTER_THAN_THE_TEXT_OF_THE_SPEC.includes(problem)).toSorted()).toEqual([]);
});
