import { accessTokenSource } from '../access-token.ts';
import type { Provider } from '../port.ts';
import { asanaConnection } from './connection.ts';
import type { ProjectLayout } from './layout.ts';
import { asanaOAuth } from './oauth.ts';
import { RequestQueue } from './request-queue.ts';
import { AsanaRest } from './rest.ts';
import { taskIdsIn } from './task-links.ts';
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
    isBuiltIn: false,
    token: options.acceptsTokens ? { label: 'Personal access token', helpUrl: 'https://app.asana.com/0/my-apps' } : null,
    oauth,
    receiveWebhook: receiveAsanaWebhook,
    taskIdsIn,
    connect(credentials, host) {
      const rest = new AsanaRest({
        apiUrl: `${options.url}/api/1.0`,
        queue: new RequestQueue(),
        accessToken: accessTokenSource(credentials, (refreshed) => host.saveCredentials(refreshed), oauth),
      });
      return asanaConnection({ rest, host, layouts, completedHistoryDays: options.completedHistoryDays });
    },
  };
}
