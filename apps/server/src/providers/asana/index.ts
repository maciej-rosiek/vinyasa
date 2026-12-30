import type { Credentials, Provider, ProviderHost } from '../port.ts';
import { asanaConnection } from './connection.ts';
import type { ProjectLayout } from './layout.ts';
import { asanaOAuth } from './oauth.ts';
import type { AsanaOAuth } from './oauth.ts';
import { RequestQueue } from './request-queue.ts';
import { AsanaRest } from './rest.ts';
import { receiveAsanaWebhook } from './webhooks.ts';

export interface AsanaProviderOptions {
  url: string;
  client: { id: string; secret: string } | null;
  acceptsTokens: boolean;
  completedHistoryDays: number;
}

export function asanaProvider(options: AsanaProviderOptions): Provider {
  const layouts = new Map<string, ProjectLayout>();
  const oauth = options.client && asanaOAuth({ loginUrl: options.url, clientId: options.client.id, clientSecret: options.client.secret });

  return {
    id: 'asana',
    name: 'Asana',
    token: options.acceptsTokens ? { label: 'Personal access token', helpUrl: 'https://app.asana.com/0/my-apps' } : null,
    oauth,
    receiveWebhook: receiveAsanaWebhook,
    connect(credentials, host) {
      const rest = new AsanaRest({
        apiUrl: `${options.url}/api/1.0`,
        queue: new RequestQueue(),
        accessToken: accessTokenSource(credentials, host, oauth),
      });
      return asanaConnection({ rest, host, layouts, completedHistoryDays: options.completedHistoryDays });
    },
  };
}

function accessTokenSource(initial: Credentials, host: ProviderHost, oauth: AsanaOAuth | null): () => Promise<string> {
  let credentials = initial;
  let refreshing: Promise<string> | undefined;

  async function refresh(): Promise<string> {
    if (credentials.kind !== 'oauth' || !oauth) {
      return credentials.kind === 'token' ? credentials.token : credentials.accessToken;
    }
    const refreshed = await oauth.refresh(credentials);
    credentials = refreshed;
    await host.saveCredentials(refreshed);
    return refreshed.accessToken;
  }

  return async () => {
    if (credentials.kind === 'token') {
      return credentials.token;
    }
    if (credentials.expiresAt > Date.now()) {
      return credentials.accessToken;
    }
    refreshing ??= refresh().finally(() => {
      refreshing = undefined;
    });
    return refreshing;
  };
}
