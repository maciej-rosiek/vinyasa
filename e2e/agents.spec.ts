import { expect, test } from './stack.ts';

test('a person approves an agent, sees it, and disconnects it', async ({ app, stack }) => {
  // given
  const redirectUrl = 'http://127.0.0.1:5999/back';
  const verifier = 'v'.repeat(43);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const registration = await fetch(`${stack.url}/oauth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_name: 'Map maker', redirect_uris: [redirectUrl] }),
  });
  const { client_id }: { client_id: string } = await registration.json();
  await app.route(`${redirectUrl}**`, (route) => route.fulfill({ body: 'Back in the agent' }));
  const query = new URLSearchParams({
    response_type: 'code',
    client_id,
    redirect_uri: redirectUrl,
    code_challenge: Buffer.from(digest).toString('base64url'),
    code_challenge_method: 'S256',
    state: 'my-state',
  });

  // when
  await app.goto(`${stack.url}/oauth/authorize?${query}`);
  await expect(app.getByRole('heading', { name: 'Connect Map maker to Vinyasa?' })).toBeVisible();
  await expect(app.getByText('a program on this computer')).toBeVisible();
  await app.getByRole('radio', { name: 'Read', exact: true }).check();
  await app.getByRole('button', { name: 'Connect' }).click();
  await app.waitForURL(/127\.0\.0\.1:5999/);
  const answer = new URL(app.url()).searchParams;
  const exchange = await fetch(`${stack.url}/oauth/token`, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id,
      code: answer.get('code') ?? '',
      code_verifier: verifier,
      redirect_uri: redirectUrl,
    }),
  });
  const { access_token }: { access_token: string } = await exchange.json();
  const statusOf = async () =>
    (await fetch(`${stack.url}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${access_token}` } })).status;
  const statusBefore = await statusOf();
  await app.goto(stack.url);
  await app.getByRole('button', { name: 'Demo workspace' }).click();
  await app.getByRole('option', { name: 'Connected agents' }).click();
  const agents = app.getByRole('list', { name: 'Agents', exact: true });
  await expect(agents).toContainText('Map maker');
  await expect(agents).toContainText('Read ·');
  await agents.getByRole('button', { name: 'Disconnect Map maker' }).click();

  // then
  await expect(app.getByText('No agent is connected.')).toBeVisible();
  expect(answer.get('state')).toBe('my-state');
  expect(statusBefore).not.toBe(401);
  expect(await statusOf()).toBe(401);
});
