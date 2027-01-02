import { isOpenPullRequest } from '@vinyasa/core';
import type { ChangedFiles, PullRequest, PullRequestAction, PullRequestDetails, PullRequestOptions } from '@vinyasa/core';
import { CodeHostError } from '../code-hosts/port.ts';
import type { CodeHostConnection, CodeHostNews, PullRequestAddress, PullRequestSnapshot, Repository } from '../code-hosts/port.ts';
import type { Credentials } from '../providers/port.ts';
import { findOne, tables } from '../storage/index.ts';
import type { Database } from '../storage/index.ts';
import type { Accounts } from './accounts.ts';
import type { CodeAccounts } from './code-accounts.ts';
import type { Draft } from './draft.ts';
import type { Reader } from './member.ts';
import { repositoryScope, userScope } from './scopes.ts';

const HISTORY_MS = 180 * 86_400_000;
const SETTLING_MS = 600_000;
const NEWS_DELAY_MS = 300;
const REPOSITORIES_AT_ONCE = 4;
const MAX_REFRESHED = 100;
const SLOWER_WITH_WEBHOOK = 10;

export interface PullRequestPace {
  repositoriesMs: number;
  pullRequestsMs: number;
  checksMs: number;
  reviewRequestsMs: number;
}

export interface PullRequestJob {
  name: string;
  interval: number;
  work(): Promise<void>;
}

interface OpenPullRequest {
  repositoryId: string;
  headCommit: string;
  settlesAt: number;
  refreshedAt: number;
}

export interface PullRequestSyncOptions {
  database: Database;
  accounts: Accounts;
  codeAccounts: CodeAccounts;
  pace: PullRequestPace;
  onDisconnected(member: Reader): void;
}

export class PullRequestSync {
  readonly #options: PullRequestSyncOptions;
  readonly #repositories = new Map<string, Repository[]>();
  readonly #checkedAt = new Map<string, number>();
  readonly #open = new Map<string, Map<string, OpenPullRequest>>();
  readonly #news = new Map<string, { member: Reader; ids: Set<string>; timer: NodeJS.Timeout }>();

  constructor(options: PullRequestSyncOptions) {
    this.#options = options;
  }

  learn(member: Pick<Reader, 'providerId' | 'userId'>): Promise<void> {
    return this.#options.codeAccounts.learn(member);
  }

  stop(): void {
    this.#news.forEach(({ timer }) => clearTimeout(timer));
  }

  jobsOf(member: Reader): PullRequestJob[] {
    const { codeAccounts, pace } = this.#options;
    const connection = codeAccounts.connection(member);
    if (!connection) {
      return [];
    }
    const slowness = codeAccounts.host.hasWebhook ? SLOWER_WITH_WEBHOOK : 1;
    const job = (name: string, interval: number, work: () => Promise<void>): PullRequestJob => ({
      name,
      interval,
      work: () => this.#guarded(member, work),
    });
    const listing = job('repositories', pace.repositoriesMs, () => this.#syncRepositories(member, connection));
    if (!this.#repositories.has(keyOf(member))) {
      return [listing];
    }
    return [
      listing,
      job('pull-requests', pace.pullRequestsMs, () => this.#syncChanges(member, connection, pace.pullRequestsMs * slowness)),
      job('checks', pace.checksMs, () => this.#refreshUnsettled(member, connection, pace.checksMs * slowness)),
      job('review-requests', pace.reviewRequestsMs, () => this.#syncReviewRequests(member, connection)),
    ];
  }

  async connect(member: Reader, credentials: Credentials): Promise<void> {
    this.#repositories.delete(keyOf(member));
    await this.#options.codeAccounts.connect(member, credentials);
  }

  async disconnect(member: Reader): Promise<void> {
    await this.#options.codeAccounts.disconnect(member);
    this.#repositories.delete(keyOf(member));
    await member.replica.change(async (draft) => {
      await this.#grant(member, [], draft);
      await draft.remove('reviewRequests', member.userId);
    });
  }

  details(member: Reader, address: PullRequestAddress): Promise<PullRequestDetails> {
    return this.#guarded(member, async () => {
      const { snapshot, ...details } = await this.#connectionOf(member).details(address);
      await this.#write(member, [snapshot]);
      return { ...details, pullRequest: this.#pullRequestOf(snapshot) };
    });
  }

  files(member: Reader, address: PullRequestAddress): Promise<ChangedFiles> {
    return this.#guarded(member, () => this.#connectionOf(member).files(address));
  }

  options(member: Reader, address: PullRequestAddress): Promise<PullRequestOptions> {
    return this.#guarded(member, () => this.#connectionOf(member).options(address));
  }

  act(member: Reader, pullRequestId: string, action: PullRequestAction): Promise<void> {
    return this.#guarded(member, () => this.#connectionOf(member).act(pullRequestId, action));
  }

  receiveNews({ repositoryId, pullRequestIds, commits }: CodeHostNews, members: readonly Reader[]): void {
    if (repositoryId === null) {
      return;
    }
    const readers = members.filter((member) => mayRead(member, repositoryId) && this.#options.codeAccounts.connection(member));
    for (const [replica, [member]] of Map.groupBy(readers, (reader) => reader.replica)) {
      const pushed = [...this.#openIn(replica.id)].filter(([, { headCommit }]) => commits.includes(headCommit)).map(([id]) => id);
      if (member) {
        this.#refreshSoon(member, [...pullRequestIds, ...pushed]);
      }
    }
  }

  async #guarded<T>(member: Reader, work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof CodeHostError && error.failure === 'unauthorized') {
        await this.disconnect(member);
        this.#options.onDisconnected(member);
      }
      throw error;
    }
  }

  #connectionOf(member: Reader): CodeHostConnection {
    const { codeAccounts } = this.#options;
    const connection = codeAccounts.connection(member);
    if (!connection) {
      throw new CodeHostError('notFound', `Connect your ${codeAccounts.host.name} account first`);
    }
    return connection;
  }

  async #syncRepositories(member: Reader, connection: CodeHostConnection): Promise<void> {
    const repositories = await connection.repositories();
    await member.replica.change((draft) => this.#grant(member, repositories, draft));
    if (!this.#repositories.has(keyOf(member))) {
      const scopes = repositories.map(({ id }) => [id, repositoryScope(id)] as const);
      const names = new Map(repositories.map(({ id, name }) => [name, id]));
      const known = await member.replica.readIn(
        'pullRequest',
        scopes.map(([, scope]) => scope),
      );
      known.forEach((pullRequest) => this.#follow(member, names.get(pullRequest.repository) ?? '', pullRequest));
    }
    this.#repositories.set(keyOf(member), repositories);
  }

  async #grant(member: Reader, repositories: Repository[], draft: Draft): Promise<void> {
    const others = [...(await draft.grantsOf(member.userId))].filter((scope) => !scope.startsWith(repositoryScope('')));
    await draft.setGrants(
      member.userId,
      new Set([...others, userScope(member.userId), ...repositories.map(({ id }) => repositoryScope(id))]),
    );
  }

  async #syncChanges(member: Reader, connection: CodeHostConnection, interval: number): Promise<void> {
    const { replica } = member;
    const dueBefore = Date.now() - interval;
    const due = (this.#repositories.get(keyOf(member)) ?? [])
      .map(({ id }) => id)
      .filter((id) => (this.#checkedAt.get(`${replica.id}/${id}`) ?? 0) <= dueBefore);
    due.forEach((id) => this.#checkedAt.set(`${replica.id}/${id}`, Date.now()));
    try {
      const waiting = [...(await connection.latestChanges(due))];
      const worker = async (): Promise<void> => {
        for (let next = waiting.shift(); next; next = waiting.shift()) {
          await this.#syncRepository(member, connection, ...next);
        }
      };
      await Promise.all(Array.from({ length: REPOSITORIES_AT_ONCE }, worker));
    } catch (error) {
      due.forEach((id) => this.#checkedAt.delete(`${replica.id}/${id}`));
      throw error;
    }
  }

  async #syncRepository(member: Reader, connection: CodeHostConnection, repositoryId: string, latest: string): Promise<void> {
    const { database } = this.#options;
    const key = { replica: member.replica.id, repository_id: repositoryId };
    const known = await findOne(database, tables.repositorySyncs, key);
    const since = known?.cursor ?? new Date(Date.now() - HISTORY_MS).toISOString();
    if (latest <= since) {
      return;
    }
    for await (const snapshots of connection.pullRequestsSince(repositoryId, since)) {
      await this.#write(member, snapshots);
    }
    await database.upsert(tables.repositorySyncs, [{ ...key, cursor: latest }], ['cursor']);
  }

  async #refreshUnsettled(member: Reader, connection: CodeHostConnection, interval: number): Promise<void> {
    const now = Date.now();
    const due = [...this.#openIn(member.replica.id)].filter(
      ([, { repositoryId, settlesAt, refreshedAt }]) => settlesAt > now && refreshedAt <= now - interval && mayRead(member, repositoryId),
    );
    const refreshed = due.slice(0, MAX_REFRESHED);
    refreshed.forEach(([, pullRequest]) => {
      pullRequest.refreshedAt = now;
    });
    await this.#refresh(
      member,
      connection,
      refreshed.map(([id]) => id),
    );
  }

  async #syncReviewRequests(member: Reader, connection: CodeHostConnection): Promise<void> {
    const { replica, userId } = member;
    const pullRequestIds = await connection.reviewRequests();
    const unknown = pullRequestIds.filter((id) => !this.#openIn(replica.id).has(id));
    await this.#refresh(member, connection, unknown);
    await replica.change(async (draft) => {
      await draft.setScopes('reviewRequests', userId, new Set([userScope(userId)]));
      await draft.put('reviewRequests', { id: userId, pullRequestIds });
    });
  }

  async #refresh(member: Reader, connection: CodeHostConnection, ids: string[]): Promise<void> {
    if (ids.length > 0) {
      await this.#write(member, await connection.pullRequests(ids));
    }
  }

  #refreshSoon(member: Reader, ids: string[]): void {
    const waiting = this.#news.get(member.replica.id);
    if (waiting) {
      ids.forEach((id) => waiting.ids.add(id));
      return;
    }
    if (ids.length === 0) {
      return;
    }
    const news = {
      member,
      ids: new Set(ids),
      timer: setTimeout(() => {
        this.#news.delete(member.replica.id);
        this.#guarded(member, () => this.#refresh(member, this.#connectionOf(member), [...news.ids])).catch((error: unknown) =>
          console.warn(`news about pull requests was not read: ${error instanceof Error ? error.message : String(error)}`),
        );
      }, NEWS_DELAY_MS),
    };
    this.#news.set(member.replica.id, news);
  }

  async #write(member: Reader, snapshots: PullRequestSnapshot[]): Promise<void> {
    const readable = snapshots.filter(({ repositoryId }) => mayRead(member, repositoryId));
    if (readable.length === 0) {
      return;
    }
    await member.replica.change(async (draft) => {
      await draft.prefetch(readable.map(({ pullRequest: { id } }) => ({ kind: 'pullRequest', id })));
      for (const snapshot of readable) {
        const pullRequest = this.#pullRequestOf(snapshot);
        const isWanted = isOpenPullRequest(pullRequest) || pullRequest.taskIds.length > 0;
        if (isWanted || (await draft.read('pullRequest', pullRequest.id)) !== null) {
          await draft.setScopes('pullRequest', pullRequest.id, new Set([repositoryScope(snapshot.repositoryId)]));
          await draft.put('pullRequest', pullRequest);
        }
      }
    });
    readable.forEach(({ repositoryId, pullRequest }) => this.#follow(member, repositoryId, pullRequest));
  }

  #pullRequestOf({ pullRequest, text }: PullRequestSnapshot): PullRequest {
    const taskIds = this.#options.accounts.providers().flatMap((provider) => provider.taskIdsIn(text));
    return { ...pullRequest, taskIds: [...new Set(taskIds)] };
  }

  #follow({ replica }: Reader, repositoryId: string, pullRequest: Omit<PullRequest, 'taskIds'>): void {
    const open = this.#openIn(replica.id);
    if (!isOpenPullRequest(pullRequest)) {
      open.delete(pullRequest.id);
      return;
    }
    const { headCommit, checks, updatedAt } = pullRequest;
    const settlesAt = checks === 'pending' ? Infinity : Date.parse(updatedAt) + SETTLING_MS;
    open.set(pullRequest.id, { repositoryId, headCommit, settlesAt, refreshedAt: Date.now() });
  }

  #openIn(replicaId: string): Map<string, OpenPullRequest> {
    const open = this.#open.get(replicaId) ?? new Map<string, OpenPullRequest>();
    this.#open.set(replicaId, open);
    return open;
  }
}

function mayRead({ replica, userId }: Reader, repositoryId: string): boolean {
  return replica.knownGrantsOf(userId).has(repositoryScope(repositoryId));
}

function keyOf({ replica, userId }: Reader): string {
  return `${replica.id}/${userId}`;
}
