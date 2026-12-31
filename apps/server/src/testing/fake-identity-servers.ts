import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';
import { randomUUID } from 'node:crypto';

export interface FakeServer {
  url: string;
  close(): Promise<void>;
}

export interface FakeOpenIdIssuer extends FakeServer {
  changePerson(person: FakePerson): void;
  closeAccount(): void;
}

export interface FakePerson {
  subject: string;
  email: string;
  emailVerified: boolean;
  name: string;
}

function listen(app: Hono): Promise<FakeServer> {
  return new Promise((resolve) => {
    const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 0 }, ({ port }) => {
      resolve({ url: `http://127.0.0.1:${port}`, close: () => new Promise((closed) => server.close(() => closed())) });
    });
  });
}

export async function startFakeOpenIdIssuer(clientId: string, firstPerson: FakePerson): Promise<FakeOpenIdIssuer> {
  let person = firstPerson;
  let isClosed = false;
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'key-1', alg: 'RS256', use: 'sig' };
  const nonces = new Map<string, string>();
  const app = new Hono();
  const server = await listen(app);
  app.get('/.well-known/openid-configuration', (context) =>
    context.json({
      issuer: server.url,
      authorization_endpoint: `${server.url}/authorize`,
      token_endpoint: `${server.url}/token`,
      jwks_uri: `${server.url}/keys`,
      response_types_supported: ['code'],
      subject_types_supported: ['public'],
      id_token_signing_alg_values_supported: ['RS256'],
    }),
  );
  app.get('/keys', (context) => context.json({ keys: [jwk] }));
  app.get('/authorize', (context) => {
    const code = randomUUID();
    nonces.set(code, context.req.query('nonce') ?? '');
    return context.redirect(`${context.req.query('redirect_uri')}?code=${code}&state=${context.req.query('state')}`);
  });
  app.post('/token', async (context) => {
    const { code, grant_type } = await context.req.parseBody();
    if (isClosed) {
      return context.json({ error: 'invalid_grant' }, 400);
    }
    if (grant_type === 'refresh_token') {
      return context.json({ access_token: randomUUID(), token_type: 'bearer', expires_in: 300, refresh_token: randomUUID() });
    }
    const idToken = await new SignJWT({
      email: person.email,
      email_verified: person.emailVerified,
      name: person.name,
      nonce: nonces.get(String(code)),
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'key-1' })
      .setIssuer(server.url)
      .setAudience(clientId)
      .setSubject(person.subject)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(privateKey);
    return context.json({
      access_token: randomUUID(),
      token_type: 'bearer',
      expires_in: 300,
      id_token: idToken,
      refresh_token: randomUUID(),
    });
  });
  return {
    ...server,
    changePerson(next) {
      person = next;
    },
    closeAccount() {
      isClosed = true;
    },
  };
}

export function startFakeGitHub(person: FakePerson): Promise<FakeServer> {
  const app = new Hono()
    .get('/login/oauth/authorize', (context) =>
      context.redirect(`${context.req.query('redirect_uri')}?code=code-1&state=${context.req.query('state')}`),
    )
    .post('/login/oauth/access_token', (context) => context.json({ access_token: 'github-token', token_type: 'bearer' }))
    .get('/api/v3/user', (context) => context.json({ id: Number(person.subject), login: 'grace', name: person.name }))
    .get('/api/v3/user/emails', (context) => context.json([{ email: person.email, primary: true, verified: person.emailVerified }]));
  return listen(app);
}

export async function startFakeResend(): Promise<FakeServer & { mails: { to: string[]; text: string }[] }> {
  const mails: { to: string[]; text: string }[] = [];
  const app = new Hono().post('/emails', async (context) => {
    const { to, text }: { to: string[]; text: string } = await context.req.json();
    mails.push({ to, text });
    return context.json({ id: randomUUID() });
  });
  return { ...(await listen(app)), mails };
}
