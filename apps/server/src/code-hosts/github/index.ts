import { accessTokenSource } from '../../providers/access-token.ts';
import type { CodeHost } from '../port.ts';
import { GitHubClient, addressesOf } from './client.ts';
import { gitHubConnection } from './connection.ts';
import { gitHubOAuth } from './oauth.ts';
import { readGitHubWebhook } from './webhook.ts';

export interface GitHubHostOptions {
  url: string;
  id: string;
  secret: string;
  webhookSecret: string | null;
}

export function gitHubHost({ url, id, secret, webhookSecret }: GitHubHostOptions): CodeHost {
  const oauth = gitHubOAuth({ url, clientId: id, clientSecret: secret });
  return {
    id: 'github',
    name: 'GitHub',
    oauth,
    hasWebhook: webhookSecret !== null,
    connect: (credentials, save) => gitHubConnection(new GitHubClient(addressesOf(url), accessTokenSource(credentials, save, oauth))),
    readWebhook: (header, body) => readGitHubWebhook(webhookSecret, header, body),
  };
}
