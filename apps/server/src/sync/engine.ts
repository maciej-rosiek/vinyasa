import { HOME } from '@vinyasa/core';
import type { CommandEnvelope, CommandOutcome, Focus, RecordLine } from '@vinyasa/core';
import { CodeHostError } from '../code-hosts/port.ts';
import { ProviderError, isGone } from '../providers/port.ts';
import type { Credentials, WebhookAnswer } from '../providers/port.ts';
import type { Database } from '../storage/index.ts';
import type { Accounts } from './accounts.ts';
import { replicaIdOf } from './accounts.ts';
import type { CodeAccounts } from './code-accounts.ts';
import { CommandRunner } from './command-runner.ts';
import { forgetProject, refreshGrantsOfColleagues } from './management.ts';
import type { Member, Reader } from './member.ts';
import { ProjectSyncs, loadProject, pollProject } from './project-sync.ts';
import { PullRequestSync } from './pull-request-sync.ts';
import type { PullRequestPace } from './pull-request-sync.ts';
import { Replica } from './replica.ts';
import { projectScope } from './scopes.ts';
import {
  loadSubIssues,
  refreshTask,
  refreshTaskDetails,
  refreshTasks,
  syncAssignedTasks,
  syncDirectory,
  syncNotifications,
  syncProjectList,
} from './workspace-sync.ts';

const TICK_MS = 500;
const MAX_CONCURRENT_JOBS = 4;
const PAUSE_AFTER_OUTAGE_MS = 5_000;
const PAUSE_AFTER_REFUSAL_MS = 120_000;
const CATCH_UP_MS = 3_000;
const VISIT_MS = 600_000;

export interface SyncPace extends PullRequestPace {
  focusedProjectMs: number;
  webhookProjectMs: number;
  otherProjectMs: number;
  notificationsMs: number;
  assignedMs: number;
  projectListMs: number;
  directoryMs: number;
  signInCheckMs: number;
}

export const DEFAULT_PACE: SyncPace = {
  focusedProjectMs: 2_500,
  webhookProjectMs: 60_000,
  otherProjectMs: 60_000,
  notificationsMs: 20_000,
  assignedMs: 60_000,
  projectListMs: 300_000,
  directoryMs: 900_000,
  signInCheckMs: 3_600_000,
  repositoriesMs: 300_000,
  pullRequestsMs: 20_000,
  checksMs: 15_000,
  reviewRequestsMs: 60_000,
};

export interface LiveListener {
  changed(): void;
  sessionChanged(): void;
  signedOut(): void;
}

interface Presence {
  member: Reader;
  focus: Focus;
  listener: LiveListener;
}

export interface EngineOptions {
  database: Database;
  accounts: Accounts;
  codeAccounts: CodeAccounts | null;
  webhookBaseUrl: string | null;
  pace: SyncPace;
}

export class SyncEngine {
  readonly pullRequests: PullRequestSync | null;
  readonly #options: EngineOptions;
  readonly #syncs: ProjectSyncs;
  readonly #commands: CommandRunner;
  readonly #replicas = new Map<string, Promise<Replica>>();
  readonly #presences = new Set<Presence>();
  readonly #lastRun = new Map<string, number>();
  readonly #running = new Map<string, Promise<void>>();
  readonly #prepared = new Set<string>();
  readonly #visits = new Map<string, { presence: Presence; end: NodeJS.Timeout }>();
  #timer: NodeJS.Timeout | undefined;

  constructor(options: EngineOptions) {
    this.#options = options;
    this.pullRequests =
      options.codeAccounts &&
      new PullRequestSync({
        ...options,
        codeAccounts: options.codeAccounts,
        onDisconnected: (member) => this.announceSession(member),
      });
    this.#syncs = new ProjectSyncs(options.database);
    this.#commands = new CommandRunner({
      database: options.database,
      accounts: options.accounts,
      reloadProject: (member, projectId) => loadProject(this.#syncs, member, projectId, false),
      forgetProject: (member, projectId) => forgetProject(this.#syncs, member, projectId),
      refreshGrants: (member) => refreshGrantsOfColleagues(member, (userId) => this.member(member.providerId, member.workspaceId, userId)),
      alert: (member, userIds) => this.#alert(member.replica.id, userIds),
      refused: (member) => this.signOut(member),
    });
  }

  start(): void {
    this.#timer = setInterval(() => this.#tick(), TICK_MS);
  }

  async stop(): Promise<void> {
    clearInterval(this.#timer);
    this.pullRequests?.stop();
    this.#visits.forEach(({ end }) => clearTimeout(end));
    await Promise.allSettled(this.#running.values());
  }

  async member(providerId: string, workspaceId: string, userId: string): Promise<Member> {
    const replica = await this.#replica(replicaIdOf(providerId, workspaceId));
    await replica.learnGrantsOf(userId);
    return { providerId, workspaceId, userId, replica, connection: await this.#options.accounts.connection(providerId, userId) };
  }

  async home(personId: string): Promise<Reader> {
    const replica = await this.#replica(HOME);
    await replica.learnGrantsOf(personId);
    await this.pullRequests?.learn({ providerId: HOME, userId: personId });
    return { providerId: HOME, workspaceId: HOME, userId: personId, replica, connection: null };
  }

  join(member: Reader, listener: LiveListener): { focus(focus: Focus): void; leave(): void } {
    const presence: Presence = { member, focus: { projectIds: [] }, listener };
    this.#presences.add(presence);
    this.#tick();
    return {
      focus: (focus) => {
        presence.focus = focus;
        this.#tick();
      },
      leave: () => {
        this.#presences.delete(presence);
      },
    };
  }

  async visit(member: Reader): Promise<void> {
    const key = keyOf(member);
    if (hasConnection(member)) {
      await this.#prepareOnce(member, key);
    }
    const known = this.#visits.get(key);
    if (known) {
      clearTimeout(known.end);
      this.#presences.delete(known.presence);
    }
    const presence: Presence = { member, focus: { projectIds: [] }, listener: { changed() {}, sessionChanged() {}, signedOut() {} } };
    const end = setTimeout(() => {
      this.#visits.delete(key);
      this.#presences.delete(presence);
    }, VISIT_MS);
    this.#visits.set(key, { presence, end });
    this.#presences.add(presence);
  }

  async leaveWorkspace(member: Member): Promise<void> {
    await member.replica.change((draft) => draft.setGrants(member.userId, new Set()));
    this.disconnect(member.providerId, member.userId, member.workspaceId);
  }

  async deleteWorkspace(member: Member, userIds: readonly string[]): Promise<void> {
    const { providerId, workspaceId, replica } = member;
    await replica.erase(userIds);
    for (const projectId of this.#syncs.known(replica.id).keys()) {
      await this.#syncs.forget(replica.id, projectId);
    }
    userIds.forEach((userId) => this.disconnect(providerId, userId, workspaceId));
  }

  async refreshTasks(member: Member, taskIds: readonly string[]): Promise<void> {
    await refreshTasks(member, taskIds);
  }

  async refreshWorkspace(member: Member): Promise<void> {
    await syncDirectory(member);
    await syncProjectList(member);
  }

  announceSession({ providerId, userId }: Pick<Reader, 'providerId' | 'userId'>): void {
    for (const { member, listener } of this.#presences) {
      if (member.providerId === providerId && member.userId === userId) {
        listener.sessionChanged();
      }
    }
  }

  async catchUpProject(member: Member, projectId: string): Promise<void> {
    const job = projectJob(member.replica.id, projectId);
    this.#runEvery(CATCH_UP_MS, job, member, () => this.#syncProject(member, projectId, false), true);
    await this.#running.get(job);
  }

  async catchUpAssigned(member: Member): Promise<void> {
    const job = `${keyOf(member)}/assigned`;
    this.#runEvery(CATCH_UP_MS, job, member, () => this.#syncAssigned(member), true);
    await this.#running.get(job);
  }

  run(member: Member, commands: CommandEnvelope[]): Promise<CommandOutcome[]> {
    return this.#commands.runAll(member, commands);
  }

  async openTask(member: Member, taskId: string): Promise<RecordLine[]> {
    await this.#guarded(member, async () => {
      await refreshTask(member, taskId, false);
      if (await member.replica.isShared('task', taskId)) {
        await refreshTaskDetails(member, taskId, false);
      }
    });
    return member.replica.linesFor(member.userId, [
      { kind: 'task', id: taskId },
      { kind: 'description', id: taskId },
      { kind: 'thread', id: taskId },
    ]);
  }

  async loadSubIssues(member: Member, parentIds: string[]): Promise<RecordLine[]> {
    const ids = await this.#guarded(member, () =>
      Promise.all(parentIds.map(async (id) => ((await member.replica.isShared('task', id)) ? loadSubIssues(member, id) : []))),
    );
    return member.replica.linesFor(
      member.userId,
      ids.flat().map((id) => ({ kind: 'task', id })),
    );
  }

  async receiveWebhook(key: string, header: (name: string) => string | undefined, body: string): Promise<WebhookAnswer | null> {
    const sync = await this.#syncs.findByWebhook(key);
    if (!sync) {
      return null;
    }
    const [providerId = ''] = sync.replica.split(':');
    const answer = this.#options.accounts.provider(providerId).receiveWebhook({ header, body, secret: sync.webhook_secret });
    if (answer.secret !== null && answer.secret !== sync.webhook_secret) {
      await this.#syncs.saveWebhookSecret(sync, answer.secret);
    }
    if (answer.changed) {
      this.#lastRun.delete(projectJob(sync.replica, sync.project_id));
      this.#tick();
    }
    return answer;
  }

  async connectCodeHost(member: Reader, credentials: Credentials): Promise<void> {
    await this.pullRequests?.connect(member, credentials);
    this.#lastRun.delete(`${keyOf(member)}/repositories`);
    this.announceSession(member);
    this.#tick();
  }

  async disconnectCodeHost(member: Reader): Promise<void> {
    await this.pullRequests?.disconnect(member);
    this.announceSession(member);
  }

  receiveCodeHostWebhook(header: (name: string) => string | undefined, body: string): boolean {
    const news = this.#options.codeAccounts?.host.readWebhook(header, body) ?? null;
    if (news === null) {
      return false;
    }
    const members = [...this.#presences].map(({ member }) => member);
    if (news.accessChanged) {
      members.forEach((member) => this.#lastRun.delete(`${keyOf(member)}/repositories`));
      this.#tick();
    }
    this.pullRequests?.receiveNews(news, members);
    return true;
  }

  #alert(replicaId: string, userIds: readonly string[]): void {
    for (const userId of userIds) {
      this.#lastRun.delete(`${replicaId}/${userId}/assigned`);
      this.#lastRun.delete(`${replicaId}/${userId}/notifications`);
    }
    if (userIds.length > 0) {
      this.#tick();
    }
  }

  #replica(replicaId: string): Promise<Replica> {
    const existing = this.#replicas.get(replicaId);
    if (existing) {
      return existing;
    }
    const replica = this.#openReplica(replicaId);
    this.#replicas.set(replicaId, replica);
    replica.catch(() => this.#replicas.delete(replicaId));
    return replica;
  }

  async #openReplica(replicaId: string): Promise<Replica> {
    await this.#syncs.learn(replicaId);
    return Replica.open(replicaId, this.#options.database, (scopes) => this.#announce(replicaId, scopes));
  }

  #announce(replicaId: string, scopes: ReadonlySet<string>): void {
    for (const { member, listener } of this.#presences) {
      if (member.replica.id === replicaId && !member.replica.knownGrantsOf(member.userId).isDisjointFrom(scopes)) {
        listener.changed();
      }
    }
  }

  #tick(): void {
    const { pace } = this.#options;
    const readers = new Map<string, Reader>();
    const focusedBy = new Map<string, Member>();
    const presences = [...this.#presences].flatMap(({ member, focus }) => (hasConnection(member) ? [{ member, focus }] : []));
    this.#presences.forEach(({ member }) => readers.set(keyOf(member), member));
    for (const { member, focus } of presences) {
      focus.projectIds.forEach((projectId) => focusedBy.set(projectJob(member.replica.id, projectId), member));
    }
    for (const { member, focus } of presences) {
      for (const projectId of focus.projectIds) {
        const interval = this.#syncs.known(member.replica.id).get(projectId)?.hasWebhook ? pace.webhookProjectMs : pace.focusedProjectMs;
        this.#runEvery(interval, projectJob(member.replica.id, projectId), member, () => this.#syncProject(member, projectId, false), true);
      }
    }
    for (const [key, member] of readers) {
      if (!hasConnection(member)) {
        for (const { name, interval, work } of this.pullRequests?.jobsOf(member) ?? []) {
          this.#runEvery(interval, `${key}/${name}`, member, work, true);
        }
        continue;
      }
      this.#runEvery(pace.projectListMs, `${key}/projects`, member, () => this.#syncProjects(member));
      this.#runEvery(pace.directoryMs, `${key}/directory`, member, () => syncDirectory(member));
      this.#runEvery(pace.notificationsMs, `${key}/notifications`, member, () => syncNotifications(member));
      this.#runEvery(pace.assignedMs, `${key}/assigned`, member, () => this.#syncAssigned(member));
      this.#pollOtherProjects(member, focusedBy);
    }
  }

  #pollOtherProjects(member: Member, focusedBy: ReadonlyMap<string, Member>): void {
    const grants = member.replica.knownGrantsOf(member.userId);
    for (const projectId of this.#syncs.known(member.replica.id).keys()) {
      const job = projectJob(member.replica.id, projectId);
      if (!focusedBy.has(job) && grants.has(projectScope(projectId))) {
        this.#runEvery(this.#options.pace.otherProjectMs, job, member, () => this.#syncProject(member, projectId, true));
      }
    }
  }

  async #prepareOnce(member: Member, key: string): Promise<void> {
    const knowsProjects = [...member.replica.knownGrantsOf(member.userId)].some((scope) => scope.startsWith(projectScope('')));
    if (!knowsProjects && !this.#prepared.has(key)) {
      await this.#prepare(member, `${key}/directory`);
    }
    this.#prepared.add(key);
  }

  async #prepare(member: Member, job: string): Promise<void> {
    try {
      await syncDirectory(member);
      await syncProjectList(member);
    } catch (error) {
      await this.#handleFailure(member, job, error);
      if (!isGone(error)) {
        throw error;
      }
    }
  }

  async #syncProjects(member: Member): Promise<void> {
    const projects = await syncProjectList(member);
    const isLocal = this.#options.accounts.provider(member.providerId).isBuiltIn;
    const own = projects.filter(({ memberIds, ownerId }) => isLocal || ownerId === member.userId || memberIds.includes(member.userId));
    await this.#loadMissing(
      member,
      own.map(({ id }) => id),
    );
  }

  async #syncAssigned(member: Member): Promise<void> {
    await this.#loadMissing(member, await syncAssignedTasks(member));
  }

  async #loadMissing(member: Member, projectIds: string[]): Promise<void> {
    const missing = projectIds.filter((projectId) => !this.#syncs.known(member.replica.id).has(projectId));
    for (const projectId of missing) {
      const job = projectJob(member.replica.id, projectId);
      this.#runEvery(this.#options.pace.otherProjectMs, job, member, () => this.#syncProject(member, projectId, true));
      await this.#running.get(job);
    }
  }

  async #syncProject(member: Member, projectId: string, inBackground: boolean): Promise<void> {
    if (!member.replica.knownGrantsOf(member.userId).has(projectScope(projectId))) {
      this.#lastRun.delete(projectJob(member.replica.id, projectId));
      return;
    }
    await pollProject(this.#syncs, member, projectId, inBackground);
    await this.#ensureWebhook(member, projectId);
  }

  async #ensureWebhook(member: Member, projectId: string): Promise<void> {
    const { webhookBaseUrl } = this.#options;
    const isPushed = webhookBaseUrl !== null && member.connection.manager === null;
    if (!isPushed || (await this.#syncs.find(member.replica.id, projectId))?.webhook_key !== null) {
      return;
    }
    const key = await this.#syncs.startWebhook(member.replica.id, projectId);
    try {
      await member.connection.background().subscribe(projectId, `${webhookBaseUrl}/${key}`);
    } catch (error) {
      console.warn(`no webhook for the project ${projectId}, polling it instead: ${messageOf(error)}`);
    }
  }

  #runEvery(interval: number, job: string, member: Reader, work: () => Promise<void>, urgent = false): void {
    const isDue = Date.now() - (this.#lastRun.get(job) ?? 0) >= interval;
    if (!isDue || this.#running.has(job) || (!urgent && this.#running.size >= MAX_CONCURRENT_JOBS * Math.max(1, this.#presences.size))) {
      return;
    }
    this.#lastRun.set(job, Date.now());
    const run = work()
      .catch((error: unknown) => this.#handleFailure(member, job, error))
      .finally(() => this.#running.delete(job));
    this.#running.set(job, run);
  }

  async #guarded<T>(member: Member, work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof ProviderError && error.failure === 'unauthorized') {
        await this.signOut(member);
      }
      throw error;
    }
  }

  async #handleFailure(member: Reader, job: string, error: unknown): Promise<void> {
    if (error instanceof ProviderError && error.failure === 'unauthorized') {
      await this.signOut(member);
      return;
    }
    const isOutage = (error instanceof ProviderError || error instanceof CodeHostError) && error.failure === 'unavailable';
    this.#lastRun.set(job, Date.now() + (isOutage ? PAUSE_AFTER_OUTAGE_MS : PAUSE_AFTER_REFUSAL_MS));
    console.warn(`${job} failed: ${messageOf(error)}`);
  }

  async signOut({ providerId, userId }: Reader): Promise<void> {
    await this.#options.accounts.deactivate(providerId, userId);
    this.disconnect(providerId, userId);
  }

  disconnect(providerId: string, userId: string, workspaceId?: string): void {
    for (const presence of this.#presences) {
      const { member } = presence;
      const isMeant = member.providerId === providerId && member.userId === userId;
      if (isMeant && (workspaceId === undefined || member.workspaceId === workspaceId)) {
        this.#presences.delete(presence);
        presence.listener.signedOut();
      }
    }
  }
}

function hasConnection(reader: Reader): reader is Member {
  return reader.connection !== null;
}

function keyOf({ replica, userId }: Reader): string {
  return `${replica.id}/${userId}`;
}

function projectJob(replicaId: string, projectId: string): string {
  return `${replicaId}/${projectScope(projectId)}`;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
