import { firstStatusesOf, plainDocument } from '@vinyasa/core';
import type { Command, CommandOutcome, SessionAnswer, SentInvitation, WorkspaceDetails } from '@vinyasa/core';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, expect, test } from 'vite-plus/test';
import { z } from 'zod';
import { startFakeResend } from './testing/fake-identity-servers.ts';
import { freePort } from './testing/free-port.ts';
import { startHarness } from './testing/harness.ts';
import type { Harness, TestClient } from './testing/harness.ts';
import { smallWorld } from './testing/small-world.ts';
import { TestAgent } from './testing/test-agent.ts';

const PNG = new Uint8Array([137, 80, 78, 71]);

let small: ReturnType<typeof smallWorld>;
let harness: Harness;
let origin = '';
let mail: Awaited<ReturnType<typeof startFakeResend>>;

beforeEach(async () => {
  small = smallWorld();
  mail = await startFakeResend();
  const port = await freePort();
  origin = `http://127.0.0.1:${port}`;
  harness = await startHarness(small.world, {
    PORT: port,
    ORIGIN: origin,
    AGENTS: 'tokens',
    ASANA_TOKENS: '1',
    MAIL: 'resend',
    MAIL_FROM: 'vinyasa@example.com',
    MAIL_KEY: 'key',
    MAIL_URL: mail.url,
  });
});

afterEach(async () => {
  await harness.close();
  await mail.close();
});

async function signIn(email: string): Promise<TestClient> {
  const post = (path: string, body: unknown) =>
    fetch(`${origin}/api${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  await post('/sign-in/email', { email });
  const token = mail.mails.at(-1)?.text.match(/sign-in#(\S+)/)?.[1];
  const answer = await post('/sign-in/email/redeem', { token });
  return harness.open((answer.headers.get('set-cookie') ?? '').split(';')[0] ?? '', '');
}

async function send<T>(client: TestClient, method: string, path: string, body?: unknown): Promise<T> {
  const answer = await client.request(`/api${path}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await answer.text();
  if (!answer.ok) {
    throw new Error(text);
  }
  return JSON.parse(text === '' ? 'null' : text);
}

async function founder(email = 'ada@example.com'): Promise<TestClient> {
  const person = await signIn(email);
  const { key } = await send<{ key: string }>(person, 'POST', '/workspaces', { name: 'Sailing club' });
  const client = harness.open(person.cookie, key);
  await client.join();
  return client;
}

async function invited(owner: TestClient, email: string): Promise<TestClient> {
  const { link } = await send<SentInvitation>(owner, 'POST', `/workspaces/${owner.key}/invitations`, { email, role: 'member' });
  const person = await signIn(email);
  await send(person, 'POST', '/workspaces/join', { token: link.split('#')[1] });
  const client = harness.open(person.cookie, owner.key);
  await client.join();
  return client;
}

async function project(client: TestClient, name: string, isPrivate = false): Promise<string> {
  const projectId = randomUUID();
  expect(await client.run({ type: 'createProject', projectId, name, color: '#5b62d6', isPrivate })).toMatchObject({ ok: true });
  return projectId;
}

async function issue(client: TestClient, title: string, changes: Partial<Extract<Command, { type: 'createTask' }>> = {}): Promise<string> {
  const outcome = await client.run({
    type: 'createTask',
    taskId: `new-${randomUUID()}`,
    projectId: null,
    statusId: null,
    parentId: null,
    title,
    description: null,
    assigneeId: null,
    priority: 0,
    estimate: null,
    dueOn: null,
    labelIds: [],
    ...changes,
  });
  return createdIn(outcome);
}

function createdIn(outcome: CommandOutcome): string {
  if (!outcome.ok || outcome.createdId === null) {
    throw new Error(outcome.ok ? 'nothing was created' : outcome.message);
  }
  return outcome.createdId;
}

async function idOf(client: TestClient): Promise<string> {
  const answer = await send<SessionAnswer>(client, 'GET', '/session');
  return answer.state === 'connected' ? answer.session.person.id : '';
}

test('a person plans in an own workspace, with projects, statuses, comments and files', async () => {
  // given
  const ada = await founder();
  const projectId = await project(ada, 'Regatta');
  const [, unstarted, started] = firstStatusesOf(projectId);

  // when
  const boat = await issue(ada, 'Repair the boat', { projectId, statusId: unstarted?.id ?? '' });
  const sail = await issue(ada, 'Sew the sail', { projectId, statusId: unstarted?.id ?? '' });
  await ada.run({ type: 'placeTask', taskId: boat, projectId, statusId: started?.id ?? '', beforeId: null, afterId: null });
  await ada.run({ type: 'addComment', taskId: boat, commentId: `new-${randomUUID()}`, body: plainDocument('The hull leaks') });
  const form = new FormData();
  form.set('file', new File([PNG], 'hull.png', { type: 'image/png' }));
  await fetch(`${origin}/api/w/${ada.key}/tasks/${boat}/attachments`, { method: 'POST', headers: { cookie: ada.cookie }, body: form });
  await ada.run({
    type: 'updateProject',
    projectId,
    changes: { statuses: firstStatusesOf(projectId).filter(({ kind }) => kind !== 'unstarted') },
  });
  await ada.pull();

  // then
  expect(ada.read('task', boat)).toMatchObject({ key: 'SAI-1', statusKind: 'started' });
  expect(ada.read('task', sail)).toMatchObject({ key: 'SAI-2', statusKind: 'backlog', placements: [{ statusName: 'Backlog' }] });
  const thread = ada.read('thread', boat);
  expect(thread?.activities.filter(({ kind }) => kind === 'comment')).toMatchObject([{ authorName: 'ada@example.com' }]);
  const file = await ada.request(`/api/attachments/${thread?.attachments[0]?.id}`);
  expect(file.headers.get('content-type')).toBe('image/png');
  expect(new Uint8Array(await file.arrayBuffer())).toEqual(PNG);
});

test('an invited person sees the shared projects, and a private one only through an assigned issue', async () => {
  // given
  const ada = await founder();
  const shared = await project(ada, 'Regatta');
  const hidden = await project(ada, 'Surprise', true);
  const stranger = await signIn('eve@example.com');
  const { link } = await send<SentInvitation>(ada, 'POST', `/workspaces/${ada.key}/invitations`, {
    email: 'grace@example.com',
    role: 'member',
  });

  // when
  const byStranger = await stranger.request('/api/workspaces/join', {
    method: 'POST',
    body: JSON.stringify({ token: link.split('#')[1] }),
  });
  const grace = await invited(ada, 'grace@example.com');
  const cake = await issue(ada, 'Bake the cake', { projectId: hidden });
  const gift = await issue(ada, 'Buy the gift', { projectId: hidden, assigneeId: await idOf(grace) });
  const assigned = await grace.until(() => grace.read('task', gift), 'the assigned issue arrives');
  const notification = await grace.until(() => grace.all('notification')[0], 'the notification arrives');
  await ada.run({ type: 'updateTask', taskId: gift, changes: { assigneeId: null } });

  // then
  expect(byStranger.status).toBe(400);
  expect(mail.mails.some(({ text }) => text.includes(link))).toBe(true);
  expect(assigned.placements).toEqual([]);
  expect(notification).toMatchObject({ kind: 'assigned', title: 'Buy the gift', read: false });
  expect(grace.all('project').map(({ id }) => id)).toEqual([shared]);
  expect(grace.read('task', cake)).toBeUndefined();
  expect(await grace.run({ type: 'updateTask', taskId: cake, changes: { title: 'Mine' } })).toMatchObject({ ok: false });
  expect((await stranger.request(`/api/w/${ada.key}/pull`, { method: 'POST', body: '{"cursor":0}' })).status).toBe(401);
  await grace.until(() => grace.read('task', gift) === undefined, 'the issue is gone after she lost it');
});

test('an issue keeps its place when people move issues between the same two again and again', async () => {
  // given
  const ada = await founder();
  const projectId = await project(ada, 'Regatta');
  const statusId = firstStatusesOf(projectId)[0]?.id ?? '';
  const last = await issue(ada, 'Last', { projectId, statusId });
  const first = await issue(ada, 'First', { projectId, statusId });
  const left = await issue(ada, 'Left', { projectId, statusId });
  const right = await issue(ada, 'Right', { projectId, statusId });

  // when
  let above = first;
  for (const taskId of Array.from({ length: 15 }, () => [left, right]).flat()) {
    await ada.run({ type: 'placeTask', taskId, projectId, statusId, beforeId: last, afterId: above });
    above = taskId;
  }
  await ada.pull();

  // then
  const ordered = ada.all('task').toSorted((one, other) => (one.placements[0]?.position ?? 0) - (other.placements[0]?.position ?? 0));
  expect(ordered.map(({ title }) => title)).toEqual(['First', 'Left', 'Right', 'Last']);
});

test('a member who is taken out loses everything, and a deleted workspace is gone for all', async () => {
  // given
  const ada = await founder();
  const projectId = await project(ada, 'Regatta');
  const grace = await invited(ada, 'grace@example.com');
  const graceId = await idOf(grace);
  const boat = await issue(ada, 'Repair the boat', { projectId, assigneeId: graceId });

  // when
  const byMember = await grace.request(`/api/workspaces/${ada.key}/members/${await idOf(ada)}`, { method: 'DELETE' });
  await send(ada, 'DELETE', `/workspaces/${ada.key}/members/${graceId}`);
  await ada.until(() => ada.read('task', boat)?.assigneeId === null, 'the issue has no assignee');
  const { members } = await send<WorkspaceDetails>(ada, 'GET', `/workspaces/${ada.key}`);
  const ofGrace = await grace.request(`/api/w/${ada.key}/pull`, { method: 'POST', body: '{"cursor":0}' });
  await send(ada, 'DELETE', `/workspaces/${ada.key}`);

  // then
  expect(byMember.status).toBe(400);
  expect(members).toMatchObject([{ role: 'owner', email: 'ada@example.com' }]);
  expect(ofGrace.status).toBe(401);
  expect(await send(ada, 'GET', '/session')).toMatchObject({ state: 'unconnected', overview: { closed: [], mayCreate: true } });
});

test('one person works in Asana and in an own workspace at the same time, also through an agent', async () => {
  // given
  const ada = await founder();
  const projectId = await project(ada, 'Regatta');
  await send(ada, 'POST', '/connect/asana/token', { token: small.ada.token });
  const answer = await send<SessionAnswer>(ada, 'GET', '/session');
  const keys = answer.state === 'connected' ? answer.session.workspaces.map(({ key }) => key) : [];
  const { token } = await send<{ token: string }>(ada, 'POST', '/agents/tokens', {
    name: 'Planner',
    access: 'write',
    days: 1,
    workspaces: keys,
  });
  const agent = new TestAgent(origin);
  await agent.connectWithToken(token);

  // when
  const createdSchema = z.object({ created: z.array(z.object({ id: z.string(), projects: z.array(z.string()) })) });
  const { created } = await agent.call(
    'create_issues',
    {
      issues: [
        { title: 'Repair the boat', project: 'Regatta', assignee: 'me' },
        { title: 'Draw the map', project: 'Roadmap', assignee: 'me' },
      ],
    },
    createdSchema,
  );
  const listSchema = z.object({ groups: z.array(z.object({ issues: z.array(z.object({ title: z.string() })) })) });
  const { groups } = await agent.call('list_issues', { mine: 'assigned' }, listSchema);

  // then
  expect(keys).toEqual([ada.key, harness.key]);
  expect(created.map(({ projects }) => projects)).toEqual([['Regatta'], ['Roadmap']]);
  expect(
    groups
      .flatMap(({ issues }) => issues)
      .map(({ title }) => title)
      .toSorted(),
  ).toEqual(['Draw the map', 'Repair the boat']);
  await ada.until(() => ada.read('task', created[0]?.id ?? '')?.placements[0]?.projectId === projectId, 'the own issue is there');
  expect(small.world.tasks.get(created[1]?.id ?? '')?.name).toBe('Draw the map');
});
