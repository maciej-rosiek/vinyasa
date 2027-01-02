import type { SessionAnswer } from '@vinyasa/core';
import { afterEach, beforeEach, expect, test } from 'vite-plus/test';
import { Browser } from './testing/browser.ts';
import { startFakeGitHub, startFakeOpenIdIssuer, startFakeResend } from './testing/fake-identity-servers.ts';
import type { FakeServer } from './testing/fake-identity-servers.ts';
import { freePort } from './testing/free-port.ts';
import { startHarness } from './testing/harness.ts';
import type { Harness } from './testing/harness.ts';
import { smallWorld } from './testing/small-world.ts';

const GRACE = { subject: '77', email: 'grace@example.com', emailVerified: true, name: 'Grace Hopper' };

let origin = '';
let harness: Harness | undefined;
let servers: FakeServer[] = [];
let browser = new Browser();

beforeEach(() => {
  servers = [];
  browser = new Browser();
});

afterEach(async () => {
  await harness?.close();
  await Promise.all(servers.map((server) => server.close()));
  harness = undefined;
});

async function start(environment: Record<string, string>): Promise<void> {
  const port = await freePort();
  origin = `http://127.0.0.1:${port}`;
  harness = await startHarness(smallWorld().world, { PORT: port, ORIGIN: origin, ...environment });
}

async function session(from: Browser = browser): Promise<SessionAnswer> {
  const answer = await from.open(`${origin}/api/session`);
  return JSON.parse(await answer.text());
}

async function openIdEnvironment(person = GRACE): Promise<Record<string, string>> {
  const issuer = await startFakeOpenIdIssuer('vinyasa', person);
  servers.push(issuer);
  return { OPENID_OKTA_ISSUER: issuer.url, OPENID_OKTA_ID: 'vinyasa', OPENID_OKTA_SECRET: 'secret' };
}

test('a person signs in with an OpenID issuer and then connects Asana', async () => {
  // given
  await start(await openIdEnvironment());

  // when
  await browser.open(`${origin}/api/sign-in/with/okta`);
  const beforeConnecting = await session();
  await browser.post(`${origin}/api/connect/asana/token`, { token: 'token-grace' });

  // then
  expect(beforeConnecting).toMatchObject({ state: 'unconnected', person: { email: GRACE.email, name: GRACE.name } });
  expect(await session()).toMatchObject({
    state: 'connected',
    session: { workspaces: [{ userId: '102' }], person: { email: GRACE.email } },
  });
});

test('GitHub and a mail link with the same verified address lead to the same person', async () => {
  // given
  const gitHub = await startFakeGitHub(GRACE);
  const resend = await startFakeResend();
  servers.push(gitHub, resend);
  await start({
    GITHUB_ID: 'id',
    GITHUB_SECRET: 'secret',
    GITHUB_URL: gitHub.url,
    MAIL_FROM: 'vinyasa@example.com',
    MAIL: 'resend',
    MAIL_KEY: 'key',
    MAIL_URL: resend.url,
  });
  await browser.open(`${origin}/api/sign-in/with/github`);
  await browser.post(`${origin}/api/connect/asana/token`, { token: 'token-grace' });
  const otherBrowser = new Browser();

  // when
  await otherBrowser.post(`${origin}/api/sign-in/email`, { email: GRACE.email });
  const token = resend.mails[0]?.text.match(/sign-in#(\S+)/)?.[1];
  const first = await otherBrowser.post(`${origin}/api/sign-in/email/redeem`, { token });
  const second = await new Browser().post(`${origin}/api/sign-in/email/redeem`, { token });

  // then
  expect(first.status).toBe(200);
  expect(await session(otherBrowser)).toMatchObject({ state: 'connected', session: { workspaces: [{ userId: '102' }] } });
  expect(second.status).toBe(400);
});

test('an unverified address does not open the account of somebody else', async () => {
  // given
  const gitHub = await startFakeGitHub(GRACE);
  servers.push(gitHub);
  const openId = await openIdEnvironment({ ...GRACE, subject: 'attacker', emailVerified: false });
  await start({ ...openId, GITHUB_ID: 'id', GITHUB_SECRET: 'secret', GITHUB_URL: gitHub.url });
  await browser.open(`${origin}/api/sign-in/with/github`);
  await browser.post(`${origin}/api/connect/asana/token`, { token: 'token-grace' });
  const attacker = new Browser();

  // when
  await attacker.open(`${origin}/api/sign-in/with/okta`);

  // then
  expect(await session(attacker)).toMatchObject({ state: 'unconnected' });
});

test('SIGNUP_ALLOW keeps other domains out', async () => {
  // given
  await start({ ...(await openIdEnvironment()), SIGNUP_ALLOW: '@team.example' });

  // when
  await browser.open(`${origin}/api/sign-in/with/okta`);

  // then
  expect(await session()).toMatchObject({ state: 'signedOut' });
  expect(browser.notice()).toBe('grace@example.com may not sign in here');
});

test('without another sign-in, the OAuth of Asana signs the person in', async () => {
  // given
  await start({ ASANA_ID: 'id', ASANA_SECRET: 'secret' });

  // when
  const options = await session();
  const withToken = await browser.post(`${origin}/api/connect/asana/token`, { token: 'token-ada' });
  await browser.open(`${origin}/api/connect/asana`);

  // then
  expect(options).toMatchObject({ options: { methods: [{ id: 'asana' }], tokenProviders: [] } });
  expect(withToken.status).toBe(404);
  expect(await session()).toMatchObject({ state: 'connected', session: { workspaces: [{ userId: '101', name: 'Demo workspace' }] } });
});

test('with another sign-in, an Asana token alone opens nothing', async () => {
  // given
  await start(await openIdEnvironment());

  // when
  const answer = await browser.post(`${origin}/api/connect/asana/token`, { token: 'token-ada' });

  // then
  expect(answer.status).toBe(403);
  expect(await session()).toMatchObject({ state: 'signedOut' });
});
