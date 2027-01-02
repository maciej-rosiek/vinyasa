import { HOME, isTemporaryId } from '@vinyasa/core';
import type { Command, OpenWorkspace, RecordKind, SearchResult, SessionInfo } from '@vinyasa/core';
import { ApiError, api } from './api.ts';
import { routed } from './routing.ts';
import { Store } from './store.ts';
import type { PendingCommand } from './store.ts';
import { WorkspaceReplica } from './workspace-replica.ts';
import type { ReplicaEvents, ReplicaStatus } from './workspace-replica.ts';

export interface RunOptions {
  delayMs?: number;
  workspace?: string | undefined;
}

export interface FoundTask extends SearchResult {
  workspace: string;
}

export class Replica {
  readonly store: Store;
  readonly session: SessionInfo;
  readonly #home: WorkspaceReplica;
  readonly #workspaces: WorkspaceReplica[];
  readonly #statusListeners = new Set<() => void>();
  #status: ReplicaStatus = { connection: 'connecting', isLoaded: false };

  constructor(session: SessionInfo, events: ReplicaEvents) {
    this.session = session;
    this.store = new Store({ userName: session.person.name, userIds: new Map(session.workspaces.map(({ key, userId }) => [key, userId])) });
    const shared = { store: this.store, events, onStatus: () => this.#updateStatus() };
    this.#home = new WorkspaceReplica({ ...shared, workspace: HOME, databaseName: homeDatabaseOf(session), isConnected: true });
    this.#workspaces = session.workspaces.map(
      (workspace) =>
        new WorkspaceReplica({
          ...shared,
          workspace: workspace.key,
          databaseName: databaseOf(workspace),
          isConnected: workspace.isConnected,
        }),
    );
  }

  async start(): Promise<void> {
    await Promise.all([this.#home, ...this.#workspaces].map((replica) => replica.start()));
  }

  stop(): void {
    [this.#home, ...this.#workspaces].forEach((replica) => replica.stop());
  }

  get status(): ReplicaStatus {
    return this.#status;
  }

  onStatus = (listener: () => void): (() => void) => {
    this.#statusListeners.add(listener);
    return () => this.#statusListeners.delete(listener);
  };

  workspaceOf(kind: RecordKind, id: string): OpenWorkspace | undefined {
    const key = this.store.workspaceOf(kind, id);
    return this.session.workspaces.find((workspace) => workspace.key === key);
  }

  run(commands: Command[], { delayMs = 0, workspace: wanted }: RunOptions = {}): PendingCommand[] {
    const pending = commands
      .flatMap((command) => routed(command, this.store, wanted))
      .map((command): PendingCommand => ({ id: crypto.randomUUID(), ...command }));
    this.store.begin(pending);
    for (const [workspace, own] of Map.groupBy(pending, (command) => command.workspace)) {
      this.#replicaOf(workspace)?.run(own, delayMs);
    }
    return pending;
  }

  withdraw({ id, workspace }: PendingCommand): boolean {
    return this.#replicaOf(workspace)?.withdraw(id) ?? false;
  }

  focus(projectIds: string[]): void {
    this.#workspaces.forEach((replica) => replica.focus(projectIds));
  }

  async prepareTask(id: string): Promise<void> {
    const taskId = this.store.realId(id);
    await this.#replicaOf(this.store.workspaceOf('task', taskId))?.prepareTask(taskId);
  }

  async openTask(id: string, force = false): Promise<void> {
    const taskId = this.store.realId(id);
    if (isTemporaryId(taskId)) {
      return;
    }
    const known = this.#replicaOf(this.store.workspaceOf('task', taskId));
    if (known) {
      await (known.isConnected ? known.openTask(taskId, force) : undefined);
      return;
    }
    await Promise.any(this.#connected().map((replica) => replica.openTask(taskId, force))).catch((error: unknown) => {
      const errors: unknown[] = error instanceof AggregateError ? error.errors : [];
      throw errors.find((candidate) => !(candidate instanceof ApiError)) ?? errors[0] ?? error;
    });
  }

  async loadSubIssues(taskIds: string[]): Promise<void> {
    const byWorkspace = Map.groupBy(taskIds, (id) => this.store.workspaceOf('task', id));
    await Promise.all(
      this.#connected().map(async (replica) => {
        const own = byWorkspace.get(replica.workspace) ?? [];
        await (own.length > 0 ? replica.loadSubIssues(own) : undefined);
      }),
    );
  }

  async upload(id: string, file: File): Promise<void> {
    const taskId = this.store.realId(id);
    await this.#replicaOf(this.store.workspaceOf('task', taskId))?.upload(taskId, file);
  }

  async search(query: string, signal: AbortSignal): Promise<FoundTask[]> {
    const answers = await Promise.allSettled(
      this.#connected().map(async ({ workspace }) =>
        (await api.search(workspace, query, signal)).map((found) => ({ ...found, workspace })),
      ),
    );
    return answers.flatMap((answer) => (answer.status === 'fulfilled' ? answer.value : []));
  }

  #connected(): WorkspaceReplica[] {
    return this.#workspaces.filter(({ isConnected }) => isConnected);
  }

  #replicaOf(workspace: string | undefined): WorkspaceReplica | undefined {
    return this.#workspaces.find((replica) => replica.workspace === workspace);
  }

  #updateStatus(): void {
    const connected = this.#connected();
    this.#status = {
      connection: this.#home.status.connection,
      isLoaded: connected.length === 0 || connected.some(({ status }) => status.isLoaded),
    };
    this.#statusListeners.forEach((listener) => listener());
  }
}

export function forgetLocalCopies(before: SessionInfo, after: SessionInfo | null): void {
  const kept = new Set(after === null ? [] : databasesOf(after));
  databasesOf(before)
    .filter((name) => !kept.has(name))
    .forEach((name) => indexedDB.deleteDatabase(name));
}

function databasesOf(session: SessionInfo): string[] {
  return [homeDatabaseOf(session), ...session.workspaces.map(databaseOf)];
}

function homeDatabaseOf({ person }: SessionInfo): string {
  return `vinyasa:${HOME}:${person.id}`;
}

function databaseOf({ provider, id, userId }: OpenWorkspace): string {
  return `vinyasa:${provider.id}:${id}:${userId}`;
}
