import { pullRequestActionSchema } from '@vinyasa/core';
import { Hono } from 'hono';
import { z } from 'zod';
import { SignInRefused } from '../auth/index.ts';
import type { CodeHost, PullRequestAddress } from '../code-hosts/port.ts';
import type { Member, PullRequestSync, SyncEngine } from '../sync/index.ts';
import { challengeOf } from './redirects.ts';
import type { Redirects } from './redirects.ts';

const PURPOSE = 'connect-code-host';
const REVIEWS_PATH = '/reviews';

const namePattern = z.string().regex(/^[\w.-]{1,100}$/);
const addressSchema = z.object({ owner: namePattern, name: namePattern, number: z.coerce.number().int().positive() });
const actionRequestSchema = z.object({ id: z.string().min(1).max(200), action: pullRequestActionSchema });

export interface PullRequestRoutesOptions {
  origin: string;
  host: CodeHost;
  redirects: Redirects;
  engine: SyncEngine;
  pullRequests: PullRequestSync;
}

export function pullRequestRoutes({ origin, host, redirects, engine, pullRequests }: PullRequestRoutesOptions) {
  const callback = `${origin}/api/code-host/callback`;

  return new Hono<{ Variables: { member: Member } }>()
    .get('/code-host/connect', (context) => {
      const { state, codeVerifier } = redirects.begin(context, PURPOSE);
      return context.redirect(host.oauth.authorizeUrl({ redirectUrl: callback, state, codeChallenge: challengeOf(codeVerifier) }));
    })

    .get('/code-host/callback', (context) =>
      redirects.to(
        context,
        async () => {
          const { codeVerifier } = redirects.end(context, PURPOSE);
          const code = context.req.query('code');
          if (code === undefined) {
            throw new SignInRefused(`${host.name} did not confirm the connection`);
          }
          await engine.connectCodeHost(context.get('member'), await host.oauth.exchange({ code, redirectUrl: callback, codeVerifier }));
          return REVIEWS_PATH;
        },
        REVIEWS_PATH,
      ),
    )

    .delete('/code-host', async (context) => {
      await engine.disconnectCodeHost(context.get('member'));
      return context.body(null, 204);
    })

    .get('/pull-requests/:owner/:name/:number', async (context) =>
      context.json(await pullRequests.details(context.get('member'), addressOf(context.req.param()))),
    )

    .get('/pull-requests/:owner/:name/:number/files', async (context) =>
      context.json(await pullRequests.files(context.get('member'), addressOf(context.req.param()))),
    )

    .get('/pull-requests/:owner/:name/:number/options', async (context) =>
      context.json(await pullRequests.options(context.get('member'), addressOf(context.req.param()))),
    )

    .post('/pull-requests/:owner/:name/:number/actions', async (context) => {
      const { id, action } = actionRequestSchema.parse(await context.req.json());
      const member = context.get('member');
      await pullRequests.act(member, id, action);
      return action.type === 'setViewed'
        ? context.body(null, 204)
        : context.json(await pullRequests.details(member, addressOf(context.req.param())));
    });
}

function addressOf(parameters: Record<string, string>): PullRequestAddress {
  const { owner, name, number } = addressSchema.parse(parameters);
  return { repository: `${owner}/${name}`, number };
}
