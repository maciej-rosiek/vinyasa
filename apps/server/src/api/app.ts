import { serveStatic } from '@hono/node-server/serve-static';
import { commandRequestSchema, pullSchema, subIssuesRequestSchema } from '@vinyasa/core';
import { Hono } from 'hono';
import { compress } from 'hono/compress';
import { getCookie } from 'hono/cookie';
import { createMiddleware } from 'hono/factory';
import { secureHeaders } from 'hono/secure-headers';
import { stream } from 'hono/streaming';
import { z } from 'zod';
import type { AgentOwner, Agents } from '../agents/index.ts';
import { SignInRefused } from '../auth/index.ts';
import type { Auth } from '../auth/index.ts';
import type { Config } from '../config/index.ts';
import { CodeHostError } from '../code-hosts/port.ts';
import { ProviderError } from '../providers/port.ts';
import type { ProviderFailure } from '../providers/port.ts';
import type { Accounts, CodeAccounts, Member, SyncEngine } from '../sync/index.ts';
import { pullRequestRoutes } from './pull-requests.ts';
import { cookieFor, redirectsWith } from './redirects.ts';
import { isSameOrigin } from './origin.ts';
import { SESSION_COOKIE, signInRoutes } from './sign-in.ts';

const LINES_PER_CHUNK = 2_000;
const MAX_SEARCH_LENGTH = 200;

const FAILURE_STATUS: Record<ProviderFailure, 400 | 401 | 404 | 503> = {
  unauthorized: 401,
  notFound: 404,
  rejected: 400,
  unavailable: 503,
};

const CODE_HOST_FAILURE_STATUS = { ...FAILURE_STATUS, unauthorized: 403 } as const;

export interface AppOptions {
  config: Config;
  auth: Auth;
  accounts: Accounts;
  codeAccounts: CodeAccounts | null;
  engine: SyncEngine;
  agents: Agents;
  webRoot: string;
}

export async function ownerFor(
  { auth, accounts }: Pick<AppOptions, 'auth' | 'accounts'>,
  token: string | undefined,
): Promise<AgentOwner | null> {
  const session = await auth.sessions.find(token);
  if (!session || session.providerId === null) {
    return null;
  }
  const link = await auth.people.connection(session.personId, session.providerId);
  if (!link || !(await accounts.isActive(session.providerId, link.userId))) {
    return null;
  }
  return { personId: session.personId, providerId: session.providerId, ...link };
}

export async function memberFor(
  options: Pick<AppOptions, 'auth' | 'accounts' | 'engine'>,
  token: string | undefined,
): Promise<Member | null> {
  const owner = await ownerFor(options, token);
  return owner && options.engine.member(owner.providerId, owner.workspaceId, owner.userId);
}

export function createApp(options: AppOptions): Hono {
  const { config, codeAccounts, engine, agents, webRoot } = options;

  const signedIn = createMiddleware<{ Variables: { member: Member } }>(async (context, next) => {
    const member = await memberFor(options, getCookie(context, SESSION_COOKIE));
    if (!member) {
      return context.json({ message: 'You are signed out' }, 401);
    }
    context.set('member', member);
    return next();
  });

  const replicaRoutes = new Hono<{ Variables: { member: Member } }>()
    .use(signedIn)
    .post('/pull', async (context) => {
      const { cursor } = pullSchema.parse(await context.req.json());
      const { replica, userId } = context.get('member');
      const lines = await replica.pull(userId, cursor);
      context.header('content-type', 'text/x-ndjson; charset=utf-8');
      return stream(context, async (output) => {
        for (let start = 0; start < lines.length; start += LINES_PER_CHUNK) {
          const chunk = lines.slice(start, start + LINES_PER_CHUNK);
          await output.write(chunk.map((line) => `${JSON.stringify(line)}\n`).join(''));
        }
      });
    })
    .post('/commands', async (context) => {
      const { commands } = commandRequestSchema.parse(await context.req.json());
      return context.json(await engine.run(context.get('member'), commands));
    })
    .post('/tasks/sub-issues', async (context) => {
      const { taskIds } = subIssuesRequestSchema.parse(await context.req.json());
      return context.json(await engine.loadSubIssues(context.get('member'), taskIds));
    })
    .post('/tasks/:id/open', async (context) => {
      return context.json(await engine.openTask(context.get('member'), context.req.param('id')));
    })
    .post('/tasks/:id/attachments', async (context) => {
      const { file } = z.object({ file: z.instanceof(File) }).parse(await context.req.parseBody());
      const member = context.get('member');
      const taskId = context.req.param('id');
      await member.connection.upload(taskId, { name: file.name, type: file.type, content: file });
      return context.json(await engine.openTask(member, taskId));
    })
    .get('/attachments/:id', async (context) => {
      const url = await context.get('member').connection.attachmentUrl(context.req.param('id'));
      return url === null ? context.notFound() : context.redirect(url);
    })
    .get('/search', async (context) => {
      const query = (context.req.query('query') ?? '').trim().slice(0, MAX_SEARCH_LENGTH);
      const { connection, workspaceId } = context.get('member');
      return context.json(query === '' ? [] : await connection.search(workspaceId, query));
    });

  if (codeAccounts && engine.pullRequests) {
    const { host } = codeAccounts;
    const redirects = redirectsWith(cookieFor(config.origin));
    replicaRoutes.route('/', pullRequestRoutes({ origin: config.origin, host, redirects, engine, pullRequests: engine.pullRequests }));
  }

  const api = new Hono()
    .post('/code-host/webhook', async (context) => {
      const isAccepted = engine.receiveCodeHostWebhook((name) => context.req.header(name), await context.req.text());
      return context.body(null, isAccepted ? 204 : 401);
    })
    .post('/hooks/:key', async (context) => {
      const body = await context.req.text();
      const answer = await engine.receiveWebhook(context.req.param('key'), (name) => context.req.header(name), body);
      return answer ? context.body('', answer.status, answer.headers) : context.body('', 410);
    })
    .use(async (context, next) => {
      const isRead = context.req.method === 'GET';
      if (!isRead && !isSameOrigin(context.req.header('origin'), context.req.header('host'), config.origin)) {
        return context.json({ message: 'The request came from another site' }, 403);
      }
      return next();
    })
    .route('/', signInRoutes(options))
    .route(
      '/agents',
      agents.apiRoutes((context) => ownerFor(options, getCookie(context, SESSION_COOKIE))),
    )
    .route('/', replicaRoutes);

  const app = new Hono()
    .use(compress())
    .use(
      secureHeaders({
        contentSecurityPolicy: {
          defaultSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:', 'https:', config.asana.url],
          connectSrc: ["'self'"],
          frameAncestors: ["'none'"],
        },
        crossOriginEmbedderPolicy: false,
      }),
    )
    .route('/api', api)
    .route('/', agents.publicRoutes)
    .use('/assets/*', async (context, next) => {
      await next();
      if (context.res.ok) {
        context.header('cache-control', 'public, max-age=31536000, immutable');
      }
    })
    .use('*', serveStatic({ root: webRoot }))
    .get('*', serveStatic({ root: webRoot, path: 'index.html' }));

  app.onError((error, context) => {
    if (error instanceof ProviderError) {
      return context.json({ message: error.message }, FAILURE_STATUS[error.failure]);
    }
    if (error instanceof CodeHostError) {
      return context.json({ message: error.message }, CODE_HOST_FAILURE_STATUS[error.failure]);
    }
    if (error instanceof SignInRefused) {
      return context.json({ message: error.message }, 403);
    }
    if (error instanceof z.ZodError || error instanceof SyntaxError) {
      return context.json({ message: 'The request is not valid' }, 400);
    }
    console.error(error);
    return context.json({ message: 'Something went wrong on the server' }, 500);
  });

  return app;
}
