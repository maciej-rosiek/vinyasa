import { oauthMetadataResponse } from '@modelcontextprotocol/server';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { cors } from 'hono/cors';
import type { Auth } from '../auth/index.ts';
import type { Config } from '../config/index.ts';
import type { Database } from '../storage/index.ts';
import type { Accounts, SyncEngine } from '../sync/index.ts';
import { AgentApps } from './apps.ts';
import { AgentDirectory } from './directory.ts';
import { mcpEndpoint } from './mcp.ts';
import { SCOPES, oauthMetadata, oauthRoutes, resourceUrlOf } from './oauth.ts';
import { isLocalHost } from './redirect-urls.ts';
import { AgentRequests } from './requests.ts';
import { agentRoutes } from './routes.ts';
import { AgentTokens } from './tokens.ts';
import type { AgentOwner } from './tokens.ts';

export { APPROVE_PATH, REQUEST_COOKIE } from './oauth.ts';
export type { AgentOwner } from './tokens.ts';

const MCP_HEADERS = [
  'authorization',
  'content-type',
  'accept',
  'last-event-id',
  'mcp-protocol-version',
  'mcp-session-id',
  'mcp-method',
  'mcp-name',
];

export interface AgentsOptions {
  config: Config;
  database: Database;
  auth: Auth;
  accounts: Accounts;
  engine: SyncEngine;
}

export interface Agents {
  publicRoutes: Hono;
  apiRoutes(ownerFor: (context: Context) => Promise<AgentOwner | null>): Hono<{ Variables: { owner: AgentOwner } }>;
}

export function createAgents({ config, database, auth, accounts, engine }: AgentsOptions): Agents {
  const { origin, agents, asana } = config;
  const apps = new AgentApps(database, agents.apps, isLocalHost(new URL(origin).hostname));
  const requests = new AgentRequests(database);
  const tokens = new AgentTokens(database);
  const directory = new AgentDirectory(database);
  const publicRoutes = new Hono();

  if (agents.oauth) {
    const metadata = {
      oauthMetadata: oauthMetadata(origin),
      resourceServerUrl: new URL(resourceUrlOf(origin)),
      scopesSupported: SCOPES,
      resourceName: 'Vinyasa',
      dangerouslyAllowInsecureIssuerUrl: true,
    };
    publicRoutes.all('/.well-known/*', (context) => oauthMetadataResponse(context.req.raw, metadata) ?? context.notFound());
    publicRoutes.route('/oauth', oauthRoutes({ origin, apps, requests, tokens }));
  }
  if (agents.oauth || agents.tokens) {
    const endpoint = mcpEndpoint({
      origin,
      acceptsApps: agents.oauth,
      acceptsTokens: agents.tokens,
      acceptsWorkspace: (workspaceId) => asana.workspaces.length === 0 || asana.workspaces.includes(workspaceId),
      mayConnect: async ({ appId }) => appId === null || apps.isStillAllowed(appId),
      auth,
      accounts,
      engine,
      tokens,
      directory,
    });
    publicRoutes.use('/mcp', cors({ origin: '*', allowHeaders: MCP_HEADERS, exposeHeaders: ['www-authenticate', 'mcp-session-id'] }));
    publicRoutes.all('/mcp', (context) => endpoint(context.req.raw));
  }
  publicRoutes.all('/.well-known/*', (context) => context.notFound());
  publicRoutes.all('/oauth/*', (context) => context.notFound());
  publicRoutes.all('/mcp', (context) => context.notFound());

  return { publicRoutes, apiRoutes: (ownerFor) => agentRoutes({ config, auth, requests, tokens, directory, ownerFor }) };
}
