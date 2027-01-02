import { serve } from '@hono/node-server';
import type { AgentOverview } from '@vinyasa/core';
import { afterEach, beforeEach, describe, expect, test } from 'vite-plus/test';
import { z } from 'zod';
import { Browser } from './testing/browser.ts';
import { startFakeOpenIdIssuer, startFakeResend } from './testing/fake-identity-servers.ts';
import type { FakeOpenIdIssuer } from './testing/fake-identity-servers.ts';
import { freePort } from './testing/free-port.ts';
import { startHarness } from './testing/harness.ts';
import type { Harness } from './testing/harness.ts';
import { smallWorld } from './testing/small-world.ts';
import type { SmallWorld } from './testing/small-world.ts';
import { TestAgent, approveRequest, openWorkspaceKeys } from './testing/test-agent.ts';

const ADA = { subject: '1', email: 'ada@example.com', emailVerified: true, name: 'Ada' };
const issue = z.looseObject({ id: z.string(), title: z.string() });
const created = z.object({ created: z.array(issue), problems: z.array(z.unknown()).optional() });
const read = issue.extend({ subIssues: z.array(issue).default([]), description: z.string().default('') });

let origin = '';
let harness: Harness | undefined;
let issuer: FakeOpenIdIssuer | undefined;
let mail: Awaited<ReturnType<typeof startFakeResend>> | undefined;
let small: SmallWorld;
let browser: Browser;

beforeEach(() => {
  small = smallWorld();
  browser = new Browser();
});

afterEach(async () => {
  await harness?.close();
  await issuer?.close();
  await mail?.close();
  harness = undefined;
  issuer = undefined;
  mail = undefined;
});

async function start(environment: Record<string, string> = {}): Promise<void> {
  const port = await freePort();
  origin = `http://127.0.0.1:${port}`;
  issuer = await startFakeOpenIdIssuer('vinyasa', ADA);
  harness = await startHarness(small.world, {
    PORT: port,
    ORIGIN: origin,
    OPENID_OKTA_ISSUER: issuer.url,
    OPENID_OKTA_ID: 'vinyasa',
    OPENID_OKTA_SECRET: 'secret',
    OPENID_OKTA_RECHECK: '1',
    ...environment,
  });
  await browser.open(`${origin}/api/sign-in/with/okta`);
  await browser.post(`${origin}/api/connect/asana/token`, { token: small.ada.token });
}

async function overview(from: Browser = browser): Promise<AgentOverview> {
  return JSON.parse(await (await from.open(`${origin}/api/agents`)).text());
}

async function status(token: string): Promise<number> {
  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
  const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
  return (await fetch(`${origin}/mcp`, { method: 'POST', headers, body })).status;
}

function exchange(parameters: Record<string, string>): Promise<Response> {
  return fetch(`${origin}/oauth/token`, { method: 'POST', body: new URLSearchParams(parameters) });
}

async function until(isDone: () => Promise<boolean>): Promise<void> {
  const deadline = Date.now() + 8_000;
  while (!(await isDone())) {
    if (Date.now() > deadline) {
      throw new Error('gave up waiting');
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

describe('an agent', () => {
  test('connects with OAuth, builds a tree of issues and sorts it', async () => {
    // given
    await start();
    const agent = new TestAgent(origin);
    await agent.connect(browser, 'write');

    // when
    const { created: issues, problems } = await agent.call(
      'create_issues',
      {
        issues: [
          {
            ref: 'trip',
            title: 'Plan the trip',
            project: 'Roadmap',
            status: 'In Progress',
            assignee: 'me',
            priority: 'high',
            description: '# Goal\n\nSee **the sea**',
          },
          { title: 'Book the ship', parent: 'trip', due: '2027-03-01' },
          { title: 'Draw the map', parent: 'trip' },
          { title: 'Pack', parent: 'trip' },
        ],
      },
      created,
    );
    const [trip, ship, map, pack] = issues.map(({ id }) => id);
    await agent.call('move_issues', { issues: [pack, ship], before: map }, z.unknown());
    await agent.call('update_issues', { issues: [trip], changes: { appendToDescription: '- bring *water*' } }, z.unknown());
    await agent.call('add_comment', { issue: trip, text: 'On it' }, z.unknown());

    // then
    expect(problems).toBeUndefined();
    const found = await agent.call('get_issue', { issue: trip }, read);
    expect(found).toMatchObject({
      status: 'In Progress',
      assignee: 'Ada',
      priority: 'High',
      description: '# Goal\n\nSee **the sea**\n\n- bring *water*',
      comments: [{ author: 'Ada', text: 'On it' }],
    });
    expect(found.subIssues.map(({ title }) => title)).toEqual(['Pack', 'Book the ship', 'Draw the map']);
    expect(small.world.task(trip ?? '').childIds).toEqual([pack, ship, map]);
    const { agents, log } = await overview();
    expect(agents).toMatchObject([{ name: 'Test agent', kind: 'app', access: 'write', isOwn: true }]);
    expect(log[0]).toMatchObject({ agentName: 'Test agent', action: 'commented', taskId: trip, taskTitle: 'Plan the trip' });
  });

  test('changes the parent of issues and the order in a status', async () => {
    // given
    const { world, ada, roadmap } = small;
    const add = (name: string) => world.createTask(ada.gid, { name }, { projectId: roadmap.gid, sectionId: roadmap.sections[0]?.gid }).gid;
    const [first, second, third] = [add('First'), add('Second'), add('Third')];
    await start();
    const agent = new TestAgent(origin);
    await agent.connect(browser, 'write');

    // when
    await agent.call('move_issues', { issues: [third, first, second], position: 'top' }, z.unknown());
    const order = [...(roadmap.sections[0]?.taskIds ?? [])];
    await agent.call('move_issues', { issues: [second, third], parent: first }, z.unknown());
    const children = [...world.task(first).childIds];
    await agent.call('move_issues', { issues: [third], makeTopLevel: true }, z.unknown());
    const cycle = agent.call('move_issues', { issues: [first], parent: second }, z.unknown());

    // then
    expect(order).toEqual([third, first, second]);
    expect(children).toEqual([second, third]);
    expect(world.task(third).parentId).toBeNull();
    await expect(cycle).rejects.toThrow('An issue cannot be below itself');
  });

  test('sees the groups and the filter of a saved view', async () => {
    // given
    const { world, ada, grace, roadmap } = small;
    const [todo, inProgress] = roadmap.sections;
    world.createTask(ada.gid, { name: 'Mine', assigneeId: ada.gid }, { projectId: roadmap.gid, sectionId: todo?.gid });
    world.createTask(ada.gid, { name: 'Of Grace', assigneeId: grace.gid }, { projectId: roadmap.gid, sectionId: inProgress?.gid });
    await start();
    const client = await browser.post(`${origin}/api/w/asana:${world.workspace.gid}/commands`, {
      commands: [
        {
          id: 'command-1',
          command: {
            type: 'saveView',
            view: {
              id: 'view-1',
              name: 'My work',
              source: `project:${roadmap.gid}`,
              createdAt: new Date().toISOString(),
              display: JSON.stringify({
                layout: 'list',
                groupBy: 'status',
                orderBy: 'manual',
                closed: 'week',
                subIssues: 'nested',
                emptyGroups: false,
                filters: { match: 'all', rules: [{ field: 'assignee', operator: 'is', values: ['me'] }] },
              }),
            },
          },
        },
      ],
    });
    const agent = new TestAgent(origin);
    await agent.connect(browser, 'read');

    // when
    const list = await agent.call('list_issues', { view: 'my work' }, z.unknown());

    // then
    expect(client.status).toBe(200);
    expect(list).toMatchObject({ view: 'My work', total: 1, groups: [{ group: 'Todo', issues: [{ title: 'Mine' }] }] });
  });

  test('with read access has no tool that changes something', async () => {
    // given
    await start();
    const agent = new TestAgent(origin);

    // when
    await agent.connect(browser, 'read');

    // then
    expect(await agent.toolNames()).toEqual(expect.not.arrayContaining(['create_issues', 'update_issues', 'move_issues', 'add_comment']));
    await expect(agent.call('create_issues', { issues: [{ title: 'No' }] }, z.unknown())).rejects.toThrow();
  });

  test('that describes itself at its own address is known by that address', async () => {
    // given
    await start();
    const documents = await new Promise<{ url: string; close(): void }>((resolve) => {
      const server = serve(
        {
          hostname: '127.0.0.1',
          port: 0,
          fetch: () =>
            Response.json({ client_id: documentUrl, client_name: 'Published agent', redirect_uris: ['http://127.0.0.1/callback'] }),
        },
        (address) => resolve({ url: `http://127.0.0.1:${address.port}/agent.json`, close: () => server.close() }),
      );
    });
    const documentUrl = documents.url;
    const agent = new TestAgent(origin);

    // when
    await agent.connect(browser, 'read', documentUrl);
    documents.close();

    // then
    expect((await overview()).agents).toMatchObject([{ name: 'Published agent', access: 'read' }]);
  });
});

describe('the access of an agent', () => {
  test('ends when a refresh token is used by two parties', async () => {
    // given
    await start();
    const agent = new TestAgent(origin);
    await agent.connect(browser, 'read');
    const client_id = agent.app?.client_id ?? '';
    const stolen = agent.tokens?.refresh_token ?? '';
    const refresh = (refresh_token: string) => exchange({ grant_type: 'refresh_token', client_id, refresh_token });
    const next = z.object({ access_token: z.string(), refresh_token: z.string() }).parse(await (await refresh(stolen)).json());
    const statusBefore = await status(next.access_token);

    // when
    const later = Date.now() + 60_000;
    const clock = Date.now;
    Date.now = () => later;
    const reuse = await refresh(stolen).finally(() => {
      Date.now = clock;
    });

    // then
    expect(statusBefore).toBe(200);
    expect(reuse.status).toBe(400);
    expect(await status(next.access_token)).toBe(401);
    expect((await refresh(next.refresh_token)).status).toBe(400);
  });

  test('goes on when two processes refresh at the same time', async () => {
    // given
    await start();
    const agent = new TestAgent(origin);
    await agent.connect(browser, 'read');
    const client_id = agent.app?.client_id ?? '';
    const refresh_token = agent.tokens?.refresh_token ?? '';

    // when
    const answers = await Promise.all([1, 2, 3, 4].map(() => exchange({ grant_type: 'refresh_token', client_id, refresh_token })));

    // then
    for (const answer of answers) {
      const { access_token } = z.object({ access_token: z.string() }).parse(await answer.json());
      expect(await status(access_token)).toBe(200);
    }
  });

  test('ends when the company closes the account of the person, also after a sign-in with a mail link', async () => {
    // given
    mail = await startFakeResend();
    const mailSettings = { MAIL: 'resend', MAIL_KEY: 'key', MAIL_FROM: 'vinyasa@example.com', MAIL_URL: mail.url };
    await start({ AGENTS: 'oauth,tokens', ...mailSettings });
    await browser.post(`${origin}/api/sign-in/email`, { email: ADA.email });
    await browser.post(`${origin}/api/sign-in/email/redeem`, { token: mail.mails[0]?.text.match(/sign-in#(\S+)/)?.[1] });
    const agent = new TestAgent(origin);
    await agent.connect(browser, 'read');
    const { token } = z.object({ token: z.string() }).parse(
      await (
        await browser.post(`${origin}/api/agents/tokens`, {
          name: 'Nightly',
          access: 'read',
          days: 30,
          workspaces: await openWorkspaceKeys(browser, origin),
        })
      ).json(),
    );
    const before = [await status(agent.tokens?.access_token ?? ''), await status(token)];

    // when
    issuer?.closeAccount();
    await until(async () => (await browser.open(`${origin}/api/agents`)).status === 401);

    // then
    expect(before).toEqual([200, 200]);
    expect([await status(agent.tokens?.access_token ?? ''), await status(token)]).toEqual([401, 401]);
  });

  test('can be ended by an admin, who sees no titles of others, but not by a colleague', async () => {
    // given
    const { world, ada, roadmap } = small;
    const [first, second] = ['Hidden one', 'Hidden two'].map((name) => world.createTask(ada.gid, { name }, { projectId: roadmap.gid }).gid);
    await start({ ADMINS: 'grace@example.com', SIGNUP_ALLOW: '*' });
    const agent = new TestAgent(origin);
    await agent.connect(browser, 'write');
    const link = `https://app.asana.com/1/${world.workspace.gid}/project/${roadmap.gid}/task/${first}`;
    await agent.call('update_issues', { issues: [link], changes: { addBlockedBy: [second] } }, z.unknown());
    const [{ id } = { id: '' }] = (await overview()).agents;
    issuer?.changePerson({ subject: '2', email: 'tom@example.com', emailVerified: true, name: 'Tom' });
    const colleague = new Browser();
    await colleague.open(`${origin}/api/sign-in/with/okta`);
    await colleague.post(`${origin}/api/connect/asana/token`, { token: small.grace.token });
    issuer?.changePerson({ subject: '3', email: 'grace@example.com', emailVerified: true, name: 'Grace' });
    const admin = new Browser();
    await admin.open(`${origin}/api/sign-in/with/okta`);
    await admin.post(`${origin}/api/connect/asana/token`, { token: small.grace.token });

    // when
    const seenByColleague = (await overview(colleague)).agents;
    const seenByAdmin = (await overview(admin)).log;
    const byColleague = await colleague.open(`${origin}/api/agents/${id}`, { method: 'DELETE' });
    const statusBetween = await status(agent.tokens?.access_token ?? '');
    const byAdmin = await admin.open(`${origin}/api/agents/${id}`, { method: 'DELETE' });

    // then
    expect(seenByColleague).toEqual([]);
    expect(seenByAdmin).toMatchObject([{ action: 'marked it as blocked by …', taskId: first, taskTitle: null }]);
    expect((await overview()).log).toMatchObject([{ action: 'marked it as blocked by "Hidden two"', taskTitle: 'Hidden one' }]);
    expect([byColleague.status, statusBetween, byAdmin.status]).toEqual([404, 200, 204]);
    expect(await status(agent.tokens?.access_token ?? '')).toBe(401);
  });

  test('is only given to the address that the app registered, with the right proof, and once', async () => {
    // given
    await start({ AGENT_APPS: '127.0.0.1' });
    const register = (redirect_uris: string[]) =>
      fetch(`${origin}/oauth/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ client_name: 'App', redirect_uris }),
      });
    const { client_id } = z.object({ client_id: z.string() }).parse(await (await register(['http://127.0.0.1/back'])).json());
    const verifier = 'v'.repeat(43);
    const challenge = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))).toString('base64url');
    const ask = (redirect_uri: string) => {
      const query = { response_type: 'code', client_id, redirect_uri, code_challenge: challenge, code_challenge_method: 'S256' };
      return browser.open(`${origin}/oauth/authorize?${new URLSearchParams(query)}`);
    };
    const approve = async () => {
      await ask('http://127.0.0.1:5555/back');
      const url = await approveRequest(browser, origin, 'write');
      return url.searchParams.get('code') ?? '';
    };
    const redeem = (code: string, code_verifier: string) => exchange({ grant_type: 'authorization_code', client_id, code, code_verifier });

    // when
    const otherAddress = await ask('https://evil.example/back');
    const otherApp = await register(['https://evil.example/back']);
    const withoutProof = await redeem(await approve(), 'w'.repeat(43));
    const code = await approve();
    const first = await redeem(code, verifier);
    const { access_token } = z.object({ access_token: z.string() }).parse(await first.clone().json());
    const statusBetween = await status(access_token);
    const second = await redeem(code, verifier);

    // then
    expect([otherAddress.status, otherApp.status, withoutProof.status, first.status, second.status]).toEqual([400, 400, 400, 200, 400]);
    expect([statusBetween, await status(access_token)]).toEqual([200, 401]);
  });
});
