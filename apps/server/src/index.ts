import { serve } from '@hono/node-server';
import { Server } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createAgents } from './agents/index.ts';
import { createApp, readerFor } from './api/app.ts';
import { serveLive } from './api/live.ts';
import { createAuth } from './auth/index.ts';
import { gitHubHost } from './code-hosts/github/index.ts';
import type { CodeHost } from './code-hosts/port.ts';
import { startSignInChecks } from './sign-in-checks.ts';
import type { Config } from './config/index.ts';
import { asanaProvider } from './providers/asana/index.ts';
import type { Provider } from './providers/port.ts';
import { builtInProvider } from './providers/vinyasa/index.ts';
import { encryptionKeyIn, openDatabase, secretBox } from './storage/index.ts';
import { Accounts, CodeAccounts, DEFAULT_PACE, SyncEngine } from './sync/index.ts';
import { Team, Workspaces } from './workspaces/index.ts';
import type { SyncPace } from './sync/index.ts';

export { readConfig } from './config/index.ts';
export type { Config } from './config/index.ts';
export type { SyncPace } from './sync/index.ts';

const WEB_ROOT = fileURLToPath(new URL('../../web/dist', import.meta.url));

export interface RunningServer {
  port: number;
  close(): Promise<void>;
}

export async function startServer(config: Config, pace: Partial<SyncPace> = {}): Promise<RunningServer> {
  const database = await openDatabase(config.databaseUrl);
  const secrets = secretBox(config.secret ?? encryptionKeyIn(config.dataDirectory));
  const builtIn = builtInProvider({ database, dataDirectory: config.dataDirectory, origin: config.origin });
  const providers = [builtIn.provider, asanaProviderOf(config)];
  const accounts = new Accounts(database, secrets, new Map(providers.map((provider) => [provider.id, provider])));
  const codeHost = codeHostOf(config);
  const codeAccounts = codeHost && new CodeAccounts(codeHost, database, secrets);
  const auth = createAuth(config, database, secrets);
  const engine = new SyncEngine({
    database,
    accounts,
    codeAccounts,
    webhookBaseUrl: config.webhooks ? `${config.origin}/api/hooks` : null,
    pace: { ...DEFAULT_PACE, ...pace },
  });
  const workspaces = new Workspaces({ config, people: auth.people, accounts, engine });
  const team = new Team({ config, people: auth.people, accounts, engine, workspaces, own: builtIn.workspaces });
  const agents = createAgents({ config, database, auth, workspaces, engine });
  const app = createApp({ config, auth, accounts, workspaces, team, codeAccounts, engine, agents, webRoot: WEB_ROOT });

  const { server, port } = await listen(app.fetch, config);
  const live = serveLive(server, {
    engine,
    ownOrigin: config.origin,
    readerFor: (token, key) => readerFor({ auth, workspaces }, token, key),
  });
  engine.start();
  const signInChecks = startSignInChecks({ auth, engine }, pace.signInCheckMs ?? DEFAULT_PACE.signInCheckMs);

  return {
    port,
    async close() {
      await signInChecks.stop();
      live.close();
      server.closeAllConnections();
      await new Promise<void>((closed) => server.close(() => closed()));
      await engine.stop();
      await database.close();
    },
  };
}

function asanaProviderOf({ asana }: Config): Provider {
  return asanaProvider({
    url: asana.url,
    client: asana.client,
    acceptsTokens: asana.tokens,
    completedHistoryDays: asana.completedHistoryDays,
  });
}

function codeHostOf({ gitHubApp }: Config): CodeHost | null {
  return gitHubApp && gitHubHost(gitHubApp);
}

function listen(
  fetch: (request: Request) => Response | Promise<Response>,
  { address: hostname, port }: Config,
): Promise<{ server: Server; port: number }> {
  return new Promise((resolve, reject) => {
    const server = serve({ fetch, hostname, port }, (address) => {
      if (server instanceof Server) {
        resolve({ server, port: address.port });
      } else {
        reject(new Error('the server does not speak HTTP/1.1'));
      }
    });
  });
}
