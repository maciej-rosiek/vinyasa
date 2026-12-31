import type { PullRequestAction, PullRequestDetails, PullRequestOptions } from '@vinyasa/core';
import { CodeWorld, startFakeGitHub } from '@vinyasa/fake-github';
import type { FakeGitHub, PullRequestObject, RepositoryObject } from '@vinyasa/fake-github';
import { afterEach, beforeEach, expect, test } from 'vite-plus/test';
import { freePort } from './testing/free-port.ts';
import { startHarness } from './testing/harness.ts';
import type { Harness, TestClient } from './testing/harness.ts';
import { smallWorld } from './testing/small-world.ts';

const PATCH = '@@ -1,1 +1,2 @@\n const map = 1;\n+const legend = 2;';

let asana: ReturnType<typeof smallWorld>;
let taskId = '';
let code: CodeWorld;
let atlas: RepositoryObject;
let gitHub: FakeGitHub;
let harness: Harness;

beforeEach(async () => {
  asana = smallWorld();
  taskId = asana.world.createTask(asana.grace.gid, { name: 'Draw the map' }, { projectId: asana.roadmap.gid }).gid;
  code = new CodeWorld();
  code.addPerson('ada', 'Ada Lovelace');
  code.addPerson('grace', 'Grace Hopper');
  atlas = code.addRepository('sea/atlas', { readers: ['ada', 'grace'] });
  gitHub = await startFakeGitHub({ world: code });
});

afterEach(async () => {
  await harness.close();
  await gitHub.close();
});

async function start(environment: Record<string, string> = {}): Promise<void> {
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const app = { GITHUB_URL: gitHub.url, GITHUB_APP_ID: 'app', GITHUB_APP_SECRET: 'secret' };
  harness = await startHarness(asana.world, { PORT: port, ORIGIN: origin, ...app, ...environment });
}

async function joined(token: string, login: string | null): Promise<TestClient> {
  const client = await harness.signIn(token);
  await client.join([asana.roadmap.gid]);
  if (login !== null) {
    gitHub.signInAs(login);
    const begun = await client.request('/api/code-host/connect');
    const confirmed = await fetch(begun.headers.get('location') ?? '', { redirect: 'manual' });
    const callback = new URL(confirmed.headers.get('location') ?? '');
    const cookie = [client.cookie, ...begun.headers.getSetCookie().map((line) => line.split(';')[0])].join('; ');
    await client.request(`${callback.pathname}${callback.search}`, { headers: { cookie } });
  }
  return client;
}

function openMap(): PullRequestObject {
  return code.open(atlas, {
    title: 'Draw the coast',
    login: 'grace',
    body: `See https://app.asana.com/1/7/project/8/task/${taskId}?focus=true`,
    requested: ['ada'],
    files: [{ path: 'map.ts', status: 'modified', patch: PATCH }],
    checks: [{ name: 'test', state: 'PENDING' }],
  });
}

async function act(client: TestClient, { id, number }: PullRequestObject, action: PullRequestAction): Promise<PullRequestDetails> {
  const answer = await client.request(`/api/pull-requests/sea/atlas/${number}/actions`, {
    method: 'POST',
    body: JSON.stringify({ id, action }),
  });
  expect(answer.status).toBe(200);
  return JSON.parse(await answer.text());
}

test('a pull request shows on its issue only for people whose own GitHub account can read it', async () => {
  // given
  const pullRequest = openMap();
  atlas.readers.delete('grace');
  await start();

  // when
  const reader = await joined(asana.ada.token, 'ada');
  const outsider = await joined(asana.grace.token, 'grace');
  const found = await reader.until(() => reader.read('pullRequest', pullRequest.id), 'the pull request is there');
  await reader.until(() => reader.all('reviewRequests')[0]?.pullRequestIds.includes(pullRequest.id), 'the review is requested');
  await outsider.until(() => outsider.read('task', taskId) && outsider.all('reviewRequests')[0], 'the outsider is synced');

  // then
  expect(found).toMatchObject({ repository: 'sea/atlas', taskIds: [taskId], state: 'open', checks: 'pending', additions: 1 });
  expect(outsider.all('pullRequest')).toEqual([]);
  expect((await outsider.request(`/api/pull-requests/sea/atlas/${pullRequest.number}`)).status).toBe(404);
  expect((await outsider.request(`/api/pull-requests/sea/atlas/${pullRequest.number}/files`)).status).toBe(404);
});

test('a review, a reply and a merge arrive on GitHub as the person', async () => {
  // given
  const pullRequest = openMap();
  await start();
  const client = await joined(asana.ada.token, 'ada');
  await client.until(() => client.read('pullRequest', pullRequest.id), 'the pull request is there');
  const { headCommit: commit } = pullRequest;

  // when
  const comments = [{ path: 'map.ts', line: 2, side: 'new' as const, body: 'Which legend?' }];
  const reviewed = await act(client, pullRequest, { type: 'review', verdict: 'approve', body: 'Good', comments, commit });
  await act(client, pullRequest, { type: 'reply', threadId: reviewed.threads[0]?.id ?? '', body: 'The *old* one' });
  const merged = await act(client, pullRequest, { type: 'merge', method: 'squash', commit });

  // then
  expect(reviewed.pullRequest.review).toBe('approved');
  expect(merged.threads[0]?.comments.map(({ html }) => html.trim())).toEqual(['<p>Which legend?</p>', '<p>The <em>old</em> one</p>']);
  expect(merged.pullRequest).toMatchObject({ state: 'merged', taskIds: [taskId] });
  expect(pullRequest).toMatchObject({ state: 'MERGED', reviews: [{ login: 'ada', state: 'APPROVED' }] });
  await client.until(() => client.read('pullRequest', pullRequest.id)?.state === 'merged', 'the merge is synced');
});

test('the text, the labels, the reviewers and a comment can be edited', async () => {
  // given
  const pullRequest = openMap();
  await start();
  const client = await joined(asana.grace.token, 'grace');
  await client.until(() => client.read('pullRequest', pullRequest.id), 'the pull request is there');
  const options: PullRequestOptions = JSON.parse(
    await (await client.request(`/api/pull-requests/sea/atlas/${pullRequest.number}/options`)).text(),
  );
  const [bug] = options.labels;
  const commented = await act(client, pullRequest, { type: 'comment', body: 'Frist' });
  const [comment] = commented.events.filter(({ kind }) => kind === 'comment');

  // when
  await act(client, pullRequest, { type: 'update', title: 'Draw the whole coast', body: 'No link any more', labelIds: [bug?.id ?? ''] });
  await act(client, pullRequest, { type: 'requestReviews', userIds: [], teamIds: [], botIds: [] });
  const edited = await act(client, pullRequest, { type: 'editComment', of: 'conversation', commentId: comment?.id ?? '', body: 'First' });

  // then
  expect(edited).toMatchObject({ text: 'No link any more', labels: [{ name: 'bug' }], pullRequest: { title: 'Draw the whole coast' } });
  expect(edited.pullRequest).toMatchObject({ taskIds: [], reviewers: [] });
  expect(edited.events.filter(({ kind }) => kind === 'comment')).toMatchObject([{ text: 'First', mayEdit: true }]);
  await client.until(() => client.read('pullRequest', pullRequest.id)?.title === 'Draw the whole coast', 'the new title is synced');
});

test('lost access and a disconnected account take the pull requests away', async () => {
  // given
  const pullRequest = openMap();
  await start();
  const [ada, grace] = [await joined(asana.ada.token, 'ada'), await joined(asana.grace.token, 'grace')];
  await ada.until(() => ada.read('pullRequest', pullRequest.id), 'Ada sees it');
  await grace.until(() => grace.read('pullRequest', pullRequest.id), 'Grace sees it');

  // when
  atlas.readers.delete('ada');
  await grace.request('/api/code-host', { method: 'DELETE' });

  // then
  await ada.until(() => ada.all('pullRequest').length === 0, 'Ada lost it');
  await grace.until(() => grace.all('pullRequest').length === 0, 'Grace lost it');
});

test('a signed webhook brings the news without polling', async () => {
  // given
  const pullRequest = openMap();
  await start({ GITHUB_APP_WEBHOOK_SECRET: 'hook' });
  const client = await joined(asana.ada.token, 'ada');
  await client.until(() => client.read('pullRequest', pullRequest.id), 'the pull request is there');
  const target = `${harness.url}/api/code-host/webhook`;

  // when
  gitHub.sendWebhooksTo(target, 'hook');
  code.finishChecks(pullRequest, 'SUCCESS');

  // then
  await client.until(() => client.read('pullRequest', pullRequest.id)?.checks === 'passing', 'the checks passed');
  const forged = await fetch(target, {
    method: 'POST',
    headers: { 'x-github-event': 'pull_request', 'x-hub-signature-256': `sha256=${'0'.repeat(64)}` },
    body: '{}',
  });
  expect(forged.status).toBe(401);
});
