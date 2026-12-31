import type { AgentOverview, AgentRequest } from '@vinyasa/core';
import { agentApprovalSchema, newAgentTokenSchema } from '@vinyasa/core';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { deleteCookie, getCookie } from 'hono/cookie';
import { createMiddleware } from 'hono/factory';
import type { Auth } from '../auth/index.ts';
import type { Config } from '../config/index.ts';
import type { AgentDirectory } from './directory.ts';
import { REQUEST_COOKIE, resourceUrlOf, returnUrl } from './oauth.ts';
import { hostOf, returnsToThisComputer } from './redirect-urls.ts';
import { smallerAccess } from './requests.ts';
import type { AgentRequests, PendingRequest } from './requests.ts';
import type { AgentOwner, AgentTokens } from './tokens.ts';

export interface AgentRoutesOptions {
  config: Config;
  auth: Auth;
  requests: AgentRequests;
  tokens: AgentTokens;
  directory: AgentDirectory;
  ownerFor(context: Context): Promise<AgentOwner | null>;
}

export function agentRoutes({
  config,
  auth,
  requests,
  tokens,
  directory,
  ownerFor,
}: AgentRoutesOptions): Hono<{ Variables: { owner: AgentOwner } }> {
  const { origin, agents } = config;

  const signedIn = createMiddleware<{ Variables: { owner: AgentOwner } }>(async (context, next) => {
    const owner = await ownerFor(context);
    if (!owner) {
      return context.json({ message: 'You are signed out' }, 401);
    }
    context.set('owner', owner);
    return next();
  });

  async function pending(context: Context): Promise<{ id: string; request: PendingRequest } | null> {
    const id = getCookie(context, REQUEST_COOKIE);
    const request = id === undefined ? null : await requests.find(id);
    return id !== undefined && request ? { id, request } : null;
  }

  const expired = (context: Context) =>
    context.json({ message: 'This request is too old, or it was already answered. Start again in the agent' }, 410);

  return new Hono<{ Variables: { owner: AgentOwner } }>()
    .use(signedIn)

    .get('/', async (context) => {
      const { personId } = context.get('owner');
      const isAdmin = await auth.people.isAdmin(personId);
      const overview: AgentOverview = {
        url: resourceUrlOf(origin),
        acceptsApps: agents.oauth,
        acceptsTokens: agents.tokens,
        isAdmin,
        agents: await directory.agents(personId, isAdmin),
        log: await directory.log(personId, isAdmin),
      };
      return context.json(overview);
    })

    .get('/request', async (context) => {
      const found = await pending(context);
      if (!found) {
        return expired(context);
      }
      const { appName, appHost, redirectUrl, access } = found.request;
      const request: AgentRequest = {
        id: found.id,
        appName,
        appHost,
        returnsTo: hostOf(redirectUrl),
        returnsToThisComputer: returnsToThisComputer(redirectUrl),
        access,
      };
      return context.json(request);
    })

    .post('/request/approve', async (context) => {
      const { requestId, access } = agentApprovalSchema.parse(await context.req.json());
      const found = await pending(context);
      if (found && found.id !== requestId) {
        return context.json({ message: 'Another app asked in the meantime. Reload the page to see which one' }, 409);
      }
      deleteCookie(context, REQUEST_COOKIE, { path: '/' });
      if (!found || !agents.oauth || !(await requests.finish(found.id))) {
        return expired(context);
      }
      const { appId, appName, redirectUrl, codeChallenge } = found.request;
      const owner = context.get('owner');
      await auth.signIns.recordIfUnknown(owner.personId);
      const code = await tokens.startApp(owner, { id: appId, name: appName }, smallerAccess(access, found.request.access), {
        redirectUrl,
        codeChallenge,
      });
      return context.json({ url: returnUrl(origin, found.request, { code }) });
    })

    .post('/request/refuse', async (context) => {
      const found = await pending(context);
      deleteCookie(context, REQUEST_COOKIE, { path: '/' });
      if (!found || !(await requests.finish(found.id))) {
        return expired(context);
      }
      return context.json({ url: returnUrl(origin, found.request, { error: 'access_denied', error_description: 'The person refused' }) });
    })

    .post('/tokens', async (context) => {
      if (!agents.tokens) {
        return context.json({ message: 'This server accepts no access tokens' }, 404);
      }
      const { name, access, days } = newAgentTokenSchema.parse(await context.req.json());
      const owner = context.get('owner');
      await auth.signIns.recordIfUnknown(owner.personId);
      return context.json({ token: await tokens.createPersonal(owner, name, access, days) });
    })

    .delete('/:id', async (context) => {
      const { personId } = context.get('owner');
      const id = context.req.param('id');
      const ownerId = await directory.ownerOf(id);
      if (ownerId === null || (ownerId !== personId && !(await auth.people.isAdmin(personId)))) {
        return context.json({ message: 'There is no such agent' }, 404);
      }
      await tokens.end(id);
      return context.body(null, 204);
    });
}
