import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { asanaApi } from './api.ts';
import type { Exchange } from './api.ts';
import type { UserObject } from './objects.ts';
import type { Resource } from './resources.ts';
import type { World } from './world.ts';

const WEBHOOK_DELAY_MS = 20;
const ACCESS_TOKEN_SECONDS = 3600;

const tokenRequestSchema = z.object({
  grant_type: z.enum(['authorization_code', 'refresh_token']),
  code: z.string().optional(),
  code_verifier: z.string().optional(),
  refresh_token: z.string().optional(),
});

interface Webhook {
  gid: string;
  resource: string;
  target: string;
  secret: string;
  timer: NodeJS.Timeout | undefined;
}

export interface FakeAsana {
  url: string;
  world: World;
  exchanges: Exchange[];
  close(): Promise<void>;
}

export interface FakeAsanaOptions {
  world: World;
  port?: number;
  latencyMs?: number;
  recordExchanges?: boolean;
}

export async function startFakeAsana({ world, port = 0, latencyMs = 0, recordExchanges = false }: FakeAsanaOptions): Promise<FakeAsana> {
  const exchanges: Exchange[] = [];
  const webhooks: Webhook[] = [];
  const accessTokens = new Map<string, UserObject>();
  const refreshTokens = new Map<string, UserObject>();
  const codes = new Map<string, { user: UserObject; challenge: string }>();
  let url = '';

  const userOfToken = (token: string) => accessTokens.get(token) ?? [...world.users.values()].find((user) => user.token === token);

  async function subscribe(resource: string, target: string): Promise<Resource> {
    const webhook: Webhook = { gid: world.newId(), resource, target, secret: randomBytes(16).toString('hex'), timer: undefined };
    const answer = await fetch(target, { method: 'POST', headers: { 'x-hook-secret': webhook.secret }, body: '{}' });
    if (!answer.ok || answer.headers.get('x-hook-secret') !== webhook.secret) {
      throw new Error('The remote server did not respond with the handshake secret.');
    }
    webhooks.push(webhook);
    return { gid: webhook.gid, resource_type: 'webhook', active: true, target, resource: { gid: resource, resource_type: 'project' } };
  }

  world.onEvent = ({ resourceIds, event }) => {
    for (const webhook of webhooks) {
      if (resourceIds.has(webhook.resource)) {
        webhook.timer ??= setTimeout(() => {
          webhook.timer = undefined;
          const body = JSON.stringify({ events: [event] });
          const signature = createHmac('sha256', webhook.secret).update(body).digest('hex');
          void fetch(webhook.target, { method: 'POST', headers: { 'x-hook-signature': signature }, body }).catch(() => undefined);
        }, WEBHOOK_DELAY_MS);
      }
    }
  };

  const app = new Hono()
    .get('/-/oauth_authorize', (context) => {
      const [user] = world.users.values();
      const redirect = new URL(context.req.query('redirect_uri') ?? '');
      const code = randomBytes(8).toString('hex');
      if (user) {
        codes.set(code, { user, challenge: context.req.query('code_challenge') ?? '' });
      }
      redirect.searchParams.set('code', code);
      redirect.searchParams.set('state', context.req.query('state') ?? '');
      return context.redirect(redirect.toString());
    })
    .post('/-/oauth_token', async (context) => {
      const request = tokenRequestSchema.parse(await context.req.parseBody());
      const user = request.grant_type === 'refresh_token' ? refreshTokens.get(request.refresh_token ?? '') : userOfCode(codes, request);
      if (!user) {
        return context.json({ error: 'invalid_grant' }, 400);
      }
      const accessToken = randomBytes(16).toString('hex');
      const refreshToken = randomBytes(16).toString('hex');
      accessTokens.set(accessToken, user);
      refreshTokens.set(refreshToken, user);
      return context.json({
        access_token: accessToken,
        token_type: 'bearer',
        expires_in: ACCESS_TOKEN_SECONDS,
        refresh_token: refreshToken,
      });
    })
    .get('/files/:id', (context) => {
      const attachment = world.attachments.get(context.req.param('id'));
      return attachment ? context.body(attachment.content, 200, { 'content-type': attachment.type }) : context.notFound();
    })
    .route(
      '/api/1.0',
      asanaApi({
        world,
        publicUrl: () => url,
        subscribe,
        userOfToken,
        latencyMs,
        onExchange: (exchange) => {
          if (recordExchanges) {
            exchanges.push(exchange);
          }
        },
      }),
    );

  return new Promise((resolve) => {
    const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port }, (address) => {
      url = `http://127.0.0.1:${address.port}`;
      resolve({
        url,
        world,
        exchanges,
        close: () =>
          new Promise((closed) => {
            webhooks.forEach(({ timer }) => clearTimeout(timer));
            if ('closeAllConnections' in server) {
              server.closeAllConnections();
            }
            server.close(() => closed());
          }),
      });
    });
  });
}

function userOfCode(
  codes: Map<string, { user: UserObject; challenge: string }>,
  { code = '', code_verifier: verifier = '' }: z.infer<typeof tokenRequestSchema>,
): UserObject | undefined {
  const pending = codes.get(code);
  codes.delete(code);
  return pending?.challenge === createHash('sha256').update(verifier).digest('base64url') ? pending.user : undefined;
}
