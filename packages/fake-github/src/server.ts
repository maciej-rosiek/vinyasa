import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { answerQuery, sum } from './graph.ts';
import type { CodeWorld } from './world.ts';

const ACCESS_TOKEN_SECONDS = 28_800;
const INSTALLATION_ID = 1;

const tokenRequestSchema = z.object({
  code: z.string().optional(),
  code_verifier: z.string().default(''),
  refresh_token: z.string().optional(),
});
const querySchema = z.object({ query: z.string(), variables: z.record(z.string(), z.unknown()).default({}) });

export interface FakeGitHub {
  url: string;
  world: CodeWorld;
  signInAs(login: string): void;
  revoke(login: string): void;
  sendWebhooksTo(target: string, secret: string): void;
  close(): Promise<void>;
}

export interface FakeGitHubOptions {
  world: CodeWorld;
  latencyMs?: number;
  mayMerge?: boolean;
}

export async function startFakeGitHub({ world, latencyMs = 0, mayMerge = true }: FakeGitHubOptions): Promise<FakeGitHub> {
  const codes = new Map<string, { login: string; challenge: string }>();
  const tokens = new Map<string, string>();
  const refreshTokens = new Map<string, string>();
  let [nextLogin = ''] = world.people.keys();
  let webhook: { target: string; secret: string } | null = null;

  world.onEvent = ({ name, repository, payload }) => {
    if (webhook) {
      const body = JSON.stringify({ ...payload, repository: { node_id: repository.id } });
      const signature = createHmac('sha256', webhook.secret).update(body).digest('hex');
      const headers = { 'x-github-event': name, 'x-hub-signature-256': `sha256=${signature}` };
      void fetch(webhook.target, { method: 'POST', headers, body }).catch(() => undefined);
    }
  };

  const loginOf = (header: string | undefined) => tokens.get((header ?? '').replace('Bearer ', ''));
  const readableBy = (login: string) => [...world.repositories.values()].filter(({ readers }) => readers.has(login));

  const api = new Hono<{ Variables: { login: string } }>()
    .use(async (context, next) => {
      await new Promise((resolve) => setTimeout(resolve, latencyMs));
      const login = loginOf(context.req.header('authorization'));
      if (login === undefined) {
        return context.json({ message: 'Bad credentials' }, 401);
      }
      context.set('login', login);
      return next();
    })
    .post('/graphql', async (context) => {
      const { query, variables } = querySchema.parse(await context.req.json());
      const { data, errors } = await answerQuery(world, context.get('login'), query, variables);
      return context.json({
        data: data ?? null,
        ...(errors ? { errors: errors.map(({ message, extensions }) => ({ message, type: extensions['type'] })) } : {}),
      });
    })
    .get('/v3/user/installations', (context) => {
      const permissions = { contents: mayMerge ? 'write' : 'read', pull_requests: 'write' };
      return context.json({ total_count: 1, installations: [{ id: INSTALLATION_ID, permissions }] });
    })
    .get('/v3/user/installations/:id/repositories', (context) => {
      const repositories = readableBy(context.get('login')).map(({ id, name }) => ({ node_id: id, full_name: name }));
      return context.json({ total_count: repositories.length, repositories });
    })
    .get('/v3/repos/:owner/:name/pulls/:number/files', (context) => {
      const { owner, name, number } = context.req.param();
      const repository = readableBy(context.get('login')).find((candidate) => candidate.name === `${owner}/${name}`);
      const found = [...world.pullRequests.values()].find((one) => one.repository === repository && one.number === Number(number));
      if (!found) {
        return context.json({ message: 'Not Found' }, 404);
      }
      const [size, page] = [Number(context.req.query('per_page') ?? 30), Number(context.req.query('page') ?? 1)];
      return context.json(
        found.files.slice((page - 1) * size, page * size).map((file) => ({
          filename: file.path,
          ...(file.previousPath === undefined ? {} : { previous_filename: file.previousPath }),
          status: file.status,
          additions: sum([file], '+'),
          deletions: sum([file], '-'),
          ...(file.patch === null ? {} : { patch: file.patch }),
        })),
      );
    });

  const app = new Hono()
    .get('/login/oauth/authorize', (context) => {
      const redirect = new URL(context.req.query('redirect_uri') ?? '');
      const code = randomBytes(8).toString('hex');
      codes.set(code, { login: nextLogin, challenge: context.req.query('code_challenge') ?? '' });
      redirect.searchParams.set('code', code);
      redirect.searchParams.set('state', context.req.query('state') ?? '');
      return context.redirect(redirect.toString());
    })
    .post('/login/oauth/access_token', async (context) => {
      const { code = '', code_verifier: verifier, refresh_token: refreshToken } = tokenRequestSchema.parse(await context.req.parseBody());
      const pending = codes.get(code);
      codes.delete(code);
      const isProven = pending?.challenge === createHash('sha256').update(verifier).digest('base64url');
      const login = refreshToken === undefined ? (isProven ? pending?.login : undefined) : refreshTokens.get(refreshToken);
      refreshTokens.delete(refreshToken ?? '');
      if (login === undefined) {
        return context.json({ error: 'bad_verification_code' });
      }
      const [accessToken, nextRefreshToken] = [randomBytes(16).toString('hex'), randomBytes(16).toString('hex')];
      tokens.set(accessToken, login);
      refreshTokens.set(nextRefreshToken, login);
      return context.json({ access_token: accessToken, expires_in: ACCESS_TOKEN_SECONDS, refresh_token: nextRefreshToken });
    })
    .route('/api', api);

  return new Promise((resolve) => {
    const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 0 }, ({ port }) => {
      resolve({
        url: `http://127.0.0.1:${port}`,
        world,
        signInAs(login) {
          nextLogin = login;
        },
        revoke(login) {
          tokens.forEach((owner, token) => owner === login && tokens.delete(token));
          refreshTokens.forEach((owner, token) => owner === login && refreshTokens.delete(token));
        },
        sendWebhooksTo(target, secret) {
          webhook = { target, secret };
        },
        close: () =>
          new Promise((closed) => {
            webhook = null;
            if ('closeAllConnections' in server) {
              server.closeAllConnections();
            }
            server.close(() => closed());
          }),
      });
    });
  });
}
