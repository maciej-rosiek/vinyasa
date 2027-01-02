import { serveStatic } from '@hono/node-server/serve-static';
import { HOME, commandRequestSchema, pullSchema, subIssuesRequestSchema } from '@vinyasa/core';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { compress } from 'hono/compress';
import { getCookie } from 'hono/cookie';
import { createMiddleware } from 'hono/factory';
import { secureHeaders } from 'hono/secure-headers';
import { stream } from 'hono/streaming';
import { z } from 'zod';
import type { Agents } from '../agents/index.ts';
import { SignInRefused } from '../auth/index.ts';
import type { Auth } from '../auth/index.ts';
import type { Config } from '../config/index.ts';
import { CodeHostError } from '../code-hosts/port.ts';
import { ProviderError } from '../providers/port.ts';
import type { ProviderFailure } from '../providers/port.ts';
import type { Accounts, CodeAccounts, Member, Reader, SyncEngine } from '../sync/index.ts';
import type { Team, Workspaces } from '../workspaces/index.ts';
import { attachmentAnswer } from './attachments.ts';
import { pullRequestRoutes } from './pull-requests.ts';
import { cookieFor, redirectsWith } from './redirects.ts';
import { isSameOrigin } from './origin.ts';
import { SESSION_COOKIE, signInRoutes } from './sign-in.ts';
import { workspaceRoutes } from './workspaces.ts';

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
  workspaces: Workspaces;
  team: Team;
  codeAccounts: CodeAccounts | null;
  engine: SyncEngine;
  agents: Agents;
  webRoot: string;
}

export async function readerFor(
  { auth, workspaces }: Pick<AppOptions, 'auth' | 'workspaces'>,
  token: string | undefined,
  key: string,
): Promise<Reader | null> {
  const session = await auth.sessions.find(token);
  if (!session) {
    return null;
  }
  return key === HOME ? workspaces.home(session.personId) : workspaces.member(session.personId, key);
}

export function createApp(options: AppOptions): Hono {
  const { config, auth, workspaces, codeAccounts, engine, agents, webRoot } = options;
  const sessionOf = (context: Context) => auth.sessions.find(getCookie(context, SESSION_COOKIE));

  const signedIn = createMiddleware<{ Variables: { member: Member } }>(async (context, next) => {
    const session = await sessionOf(context);
    const member = session && (await workspaces.member(session.personId, context.req.param('key') ?? ''));
    if (!member) {
      return context.json({ message: 'This workspace is not connected' }, 401);
    }
    context.set('member', member);
    return next();
  });

  const atHome = createMiddleware<{ Variables: { home: Reader } }>(async (context, next) => {
    const session = await sessionOf(context);
    if (!session) {
      return context.json({ message: 'You are signed out' }, 401);
    }
    context.set('home', await workspaces.home(session.personId));
    return next();
  });

  async function pull(context: Context, { replica, userId }: Reader): Promise<Response> {
    const { cursor } = pullSchema.parse(await context.req.json());
    const lines = await replica.pull(userId, cursor);
    context.header('content-type', 'text/x-ndjson; charset=utf-8');
    return stream(context, async (output) => {
      for (let start = 0; start < lines.length; start += LINES_PER_CHUNK) {
        const chunk = lines.slice(start, start + LINES_PER_CHUNK);
        await output.write(chunk.map((line) => `${JSON.stringify(line)}\n`).join(''));
      }
    });
  }

  const memberRoutes = new Hono<{ Variables: { member: Member } }>()
    .use(signedIn)
    .post('/pull', (context) => pull(context, context.get('member')))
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
    .get('/search', async (context) => {
      const query = (context.req.query('query') ?? '').trim().slice(0, MAX_SEARCH_LENGTH);
      const { connection, workspaceId } = context.get('member');
      return context.json(query === '' ? [] : await connection.search(workspaceId, query));
    });

  const homeRoutes = new Hono<{ Variables: { home: Reader } }>()
    .use(atHome)
    .post('/home/pull', (context) => pull(context, context.get('home')))
    .get('/attachments/:id', async (context) => {
      const members = await workspaces.members(context.get('home').userId);
      return attachmentAnswer(context, members, context.req.param('id'));
    });

  if (codeAccounts && engine.pullRequests) {
    const { host } = codeAccounts;
    const redirects = redirectsWith(cookieFor(config.origin));
    homeRoutes.route('/', pullRequestRoutes({ origin: config.origin, host, redirects, engine, pullRequests: engine.pullRequests }));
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
      agents.apiRoutes(async (context) => (await sessionOf(context))?.personId ?? null),
    )
    .route('/workspaces', workspaceRoutes(options))
    .route('/w/:key', memberRoutes)
    .route('/', homeRoutes);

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
