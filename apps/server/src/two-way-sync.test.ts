import { plainDocument, projectSource, textOf } from '@vinyasa/core';
import { afterEach, describe, expect, test } from 'vite-plus/test';
import { freePort } from './testing/free-port.ts';
import { startHarness } from './testing/harness.ts';
import type { Harness } from './testing/harness.ts';
import { smallWorld } from './testing/small-world.ts';

let harness: Harness | undefined;

afterEach(async () => {
  await harness?.close();
  harness = undefined;
});

describe('two-way sync', () => {
  test('a change in Asana reaches a client', async () => {
    // given
    const { world, ada, grace, roadmap } = smallWorld();
    const [todo, inProgress] = roadmap.sections;
    const task = world.createTask(grace.gid, { name: 'Draw the map' }, { projectId: roadmap.gid, sectionId: todo?.gid });
    harness = await startHarness(world);
    const client = await harness.signIn(ada.token);
    await client.join([roadmap.gid]);
    await client.until(() => client.read('task', task.gid), 'the task is there');

    // when
    world.updateTask(grace.gid, task.gid, { name: 'Draw a better map', assigneeId: ada.gid });
    world.addToProject(grace.gid, task.gid, roadmap.gid, inProgress?.gid);

    // then
    const changed = await client.until(() => {
      const current = client.read('task', task.gid);
      return current?.placements[0]?.statusId === inProgress?.gid && current;
    }, 'the task has moved');
    expect(changed).toMatchObject({ title: 'Draw a better map', assigneeId: ada.gid, statusKind: 'started' });
  });

  test('a change of a client reaches Asana with the identity of the person', async () => {
    // given
    const { world, ada, grace, roadmap, priority } = smallWorld();
    const [, , done] = roadmap.sections;
    harness = await startHarness(world);
    const client = await harness.signIn(grace.token);
    await client.join([roadmap.gid]);
    await client.until(() => client.read('project', roadmap.gid)?.loaded, 'the project is loaded');

    // when
    const created = await client.run({
      type: 'createTask',
      taskId: 'new-1',
      projectId: roadmap.gid,
      statusId: roadmap.sections[1]?.gid ?? '',
      parentId: null,
      title: 'Sail around the world',
      description: plainDocument('Bring <water>\nand a map'),
      assigneeId: ada.gid,
      priority: 2,
      estimate: 5,
      dueOn: '2027-03-01',
      labelIds: ['301'],
    });
    await client.run({ type: 'addComment', taskId: 'new-1', commentId: 'new-2', body: plainDocument('Wind is good') });
    await client.run({
      type: 'placeTask',
      taskId: 'new-1',
      projectId: roadmap.gid,
      statusId: done?.gid ?? '',
      beforeId: null,
      afterId: null,
    });

    // then
    const taskId = created.ok ? (created.createdId ?? '') : '';
    expect(world.task(taskId)).toMatchObject({
      name: 'Sail around the world',
      htmlNotes: '<body>Bring &lt;water&gt;\nand a map</body>',
      createdById: grace.gid,
      assigneeId: ada.gid,
      dueOn: '2027-03-01',
      tagIds: ['301'],
      completed: true,
    });
    expect(world.task(taskId).fieldValues[priority.gid]).toBe('411');
    expect(done?.taskIds).toEqual([taskId]);
    expect(client.read('task', taskId)).toMatchObject({ priority: 2, estimate: 5, statusKind: 'completed' });
    const comment = client.read('thread', taskId)?.activities.find(({ kind }) => kind === 'comment');
    expect(comment && textOf(comment.body)).toBe('Wind is good');
  });

  test('a repeated command creates one task', async () => {
    // given
    const { world, ada, roadmap } = smallWorld();
    harness = await startHarness(world);
    const client = await harness.signIn(ada.token);
    const command = {
      type: 'createTask',
      taskId: 'new-1',
      projectId: roadmap.gid,
      statusId: null,
      parentId: null,
      title: 'Only once',
      description: null,
      assigneeId: null,
      priority: 0,
      estimate: null,
      dueOn: null,
      labelIds: [],
    } as const;

    // when
    const first = await client.run({ ...command, labelIds: [] }, 'command-1');
    const second = await client.run({ ...command, labelIds: [] }, 'command-1');

    // then
    expect(first.ok && second.ok && first.createdId === second.createdId).toBe(true);
    expect(world.tasks.size).toBe(1);
  });

  test('a refused change is reported with the reason of Asana', async () => {
    // given
    const { world, ada, roadmap } = smallWorld();
    const task = world.createTask(ada.gid, { name: 'No due date' }, { projectId: roadmap.gid });
    harness = await startHarness(world);
    const client = await harness.signIn(ada.token);

    // when
    const outcome = await client.run({ type: 'updateTask', taskId: task.gid, changes: { startOn: '2027-01-01' } });

    // then
    expect(outcome).toMatchObject({ ok: false, retry: false, message: 'start_on: A due date must be present to set a start date' });
  });
});

describe('visibility', () => {
  test('a person never receives a private project, also not as a placement of a shared task', async () => {
    // given
    const { world, ada, grace, roadmap, secret } = smallWorld();
    const shared = world.createTask(ada.gid, { name: 'Shared' }, { projectId: roadmap.gid });
    world.addToProject(ada.gid, shared.gid, secret.gid);
    const hidden = world.createTask(ada.gid, { name: 'Hidden' }, { projectId: secret.gid });
    harness = await startHarness(world);
    const adaClient = await harness.signIn(ada.token);
    const graceClient = await harness.signIn(grace.token);
    await adaClient.join([secret.gid, roadmap.gid]);
    await adaClient.until(() => adaClient.read('task', hidden.gid), 'Ada has the hidden task');

    // when
    await graceClient.join([roadmap.gid]);
    await graceClient.until(() => graceClient.read('task', shared.gid), 'Grace has the shared task');
    world.updateTask(grace.gid, shared.gid, { name: 'Shared and renamed' });
    await graceClient.until(() => graceClient.read('task', shared.gid)?.title === 'Shared and renamed', 'Grace has the new title');

    // then
    expect(graceClient.read('project', secret.gid)).toBeUndefined();
    expect(graceClient.read('task', hidden.gid)).toBeUndefined();
    expect(graceClient.read('task', shared.gid)?.placements.map(({ projectId }) => projectId)).toEqual([roadmap.gid]);
    await adaClient.until(() => adaClient.read('task', shared.gid)?.title === 'Shared and renamed', 'Ada has the new title');
    expect(adaClient.read('task', shared.gid)?.placements).toHaveLength(2);
  });

  test('losing access to a project removes its tasks from the client', async () => {
    // given
    const { world, ada, grace, secret } = smallWorld();
    secret.memberIds.push(grace.gid);
    const task = world.createTask(ada.gid, { name: 'For members' }, { projectId: secret.gid });
    harness = await startHarness(world);
    const client = await harness.signIn(grace.token);
    await client.join([secret.gid]);
    await client.until(() => client.read('task', task.gid), 'the task is there');

    // when
    secret.memberIds.pop();

    // then
    await client.until(() => !client.read('task', task.gid) && !client.read('project', secret.gid), 'the project is gone');
  });

  test('a person who left the workspace sees nothing more, and takes nothing away from the others', async () => {
    // given
    const { world, ada, grace, roadmap } = smallWorld();
    const task = world.createTask(ada.gid, { name: 'Stays' }, { projectId: roadmap.gid });
    harness = await startHarness(world, {}, { projectListMs: 60_000, directoryMs: 60_000, assignedMs: 60_000, notificationsMs: 60_000 });
    const adaClient = await harness.signIn(ada.token);
    const graceClient = await harness.signIn(grace.token);
    for (const client of [adaClient, graceClient]) {
      await client.join([roadmap.gid]);
      await client.until(() => client.read('task', task.gid), 'the task is there');
    }

    // when
    world.formerMemberIds.add(grace.gid);
    await graceClient.request(`/api/w/${harness.key}/tasks/${task.gid}/open`, { method: 'POST' });

    // then
    await graceClient.until(() => graceClient.all('task').length === 0 && graceClient.all('project').length === 0, 'Grace has nothing');
    await adaClient.pull();
    expect(adaClient.read('task', task.gid)?.title).toBe('Stays');
  });
});

describe('views', () => {
  test('a shared view reaches the people of its project, and only the owner decides who may change it', async () => {
    // given
    const { world, ada, grace, roadmap, secret } = smallWorld();
    harness = await startHarness(world);
    const owner = await harness.signIn(ada.token);
    const colleague = await harness.signIn(grace.token);
    for (const client of [owner, colleague]) {
      await client.join();
      await client.until(() => client.read('project', roadmap.gid), 'the project is there');
    }
    const view = { id: 'view-1', name: 'Urgent', source: projectSource(roadmap.gid), display: '{}', createdAt: '2027-01-01' };
    const hidden = { ...view, id: 'view-2', source: projectSource(secret.gid), sharing: 'editable' as const };

    // when
    await owner.run({ type: 'saveView', view: { ...view, sharing: 'readable' } });
    await owner.run({ type: 'saveView', view: hidden });
    const received = await colleague.until(() => colleague.read('view', view.id), 'the shared view is there');
    const refused = await colleague.run({ type: 'saveView', view: { ...received, name: 'Mine now' } });
    await owner.run({ type: 'saveView', view: { ...view, sharing: 'editable' } });
    const accepted = await colleague.run({ type: 'saveView', view: { ...received, name: 'Very urgent', sharing: undefined } });
    const notDeleted = await colleague.run({ type: 'deleteView', viewId: view.id });

    // then
    expect(refused).toMatchObject({ ok: false, retry: false });
    expect(notDeleted).toMatchObject({ ok: false });
    expect(accepted.ok).toBe(true);
    await owner.pull();
    expect(owner.read('view', view.id)).toMatchObject({ name: 'Very urgent', ownerId: ada.gid, sharing: 'editable' });
    expect(colleague.read('view', hidden.id)).toBeUndefined();
    await owner.run({ type: 'saveView', view });
    await colleague.until(() => !colleague.read('view', view.id), 'the view is private again');
  });
});

describe('inbox', () => {
  test('a comment of a colleague arrives, and reading it marks it as read in Asana', async () => {
    // given
    const { world, ada, grace, roadmap } = smallWorld();
    const task = world.createTask(ada.gid, { name: 'Discuss' }, { projectId: roadmap.gid });
    harness = await startHarness(world);
    const client = await harness.signIn(ada.token);
    await client.join();

    // when
    world.addComment(grace.gid, task.gid, '<body>What about Tuesday?</body>');
    const notification = await client.until(() => client.all('notification')[0], 'the notification is there');
    await client.run({ type: 'markNotifications', notificationIds: [notification.id], read: true });

    // then
    expect(notification).toMatchObject({ kind: 'comment', actorId: grace.gid, taskId: task.gid, title: 'Discuss', read: false });
    expect(world.notifications[0]?.read).toBe(true);
    expect(client.read('notification', notification.id)?.read).toBe(true);
  });

  test('a webhook brings a change long before the next poll', async () => {
    // given
    const { world, ada, grace, roadmap } = smallWorld();
    const task = world.createTask(grace.gid, { name: 'Draw the map' }, { projectId: roadmap.gid });
    const slow = {
      focusedProjectMs: 600_000,
      webhookProjectMs: 600_000,
      otherProjectMs: 600_000,
      assignedMs: 600_000,
      projectListMs: 600_000,
    };
    const port = await freePort();
    harness = await startHarness(world, { PORT: port, ORIGIN: `http://127.0.0.1:${port}`, WEBHOOKS: '1' }, slow);
    const client = await harness.signIn(ada.token);
    await client.join([roadmap.gid]);
    await client.until(() => client.read('project', roadmap.gid)?.loaded, 'the project is loaded');
    await expect.poll(() => harness?.asana.exchanges.some(({ path }) => path.endsWith('/webhooks'))).toBe(true);

    // when
    world.updateTask(grace.gid, task.gid, { name: 'Draw a better map' });

    // then
    await client.until(() => client.read('task', task.gid)?.title === 'Draw a better map', 'the new title is there');
  });
});
