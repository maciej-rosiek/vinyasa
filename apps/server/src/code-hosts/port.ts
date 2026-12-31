import type { ChangedFiles, CodeUser, PullRequest, PullRequestAction, PullRequestDetails, PullRequestOptions } from '@vinyasa/core';
import type { Credentials, OAuthSupport, ProviderFailure } from '../providers/port.ts';

export interface Repository {
  id: string;
  name: string;
}

export interface PullRequestSnapshot {
  repositoryId: string;
  pullRequest: Omit<PullRequest, 'taskIds'>;
  text: string;
}

export interface PullRequestAddress {
  repository: string;
  number: number;
}

export interface DetailsSnapshot extends Omit<PullRequestDetails, 'pullRequest'> {
  snapshot: PullRequestSnapshot;
}

export interface CodeHostConnection {
  user(): Promise<CodeUser>;
  repositories(): Promise<Repository[]>;
  latestChanges(repositoryIds: string[]): Promise<Map<string, string>>;
  pullRequestsSince(repositoryId: string, since: string): AsyncIterable<PullRequestSnapshot[]>;
  pullRequests(ids: string[]): Promise<PullRequestSnapshot[]>;
  reviewRequests(): Promise<string[]>;
  details(address: PullRequestAddress): Promise<DetailsSnapshot>;
  files(address: PullRequestAddress): Promise<ChangedFiles>;
  options(address: PullRequestAddress): Promise<PullRequestOptions>;
  act(pullRequestId: string, action: PullRequestAction): Promise<void>;
}

export interface CodeHostNews {
  accessChanged: boolean;
  repositoryId: string | null;
  pullRequestIds: string[];
  commits: string[];
}

export interface CodeHost {
  id: string;
  name: string;
  oauth: OAuthSupport;
  hasWebhook: boolean;
  connect(credentials: Credentials, save: (credentials: Credentials) => Promise<void>): CodeHostConnection;
  readWebhook(header: (name: string) => string | undefined, body: string): CodeHostNews | null;
}

export class CodeHostError extends Error {
  readonly failure: ProviderFailure;

  constructor(failure: ProviderFailure, message: string) {
    super(message);
    this.failure = failure;
  }
}
