import type { Command, CommandOutcome, LiveMessage, RecordKind, RecordLine, SessionInfo } from '@vinyasa/core';
import { ApiError, api } from './api.ts';
import { ReplicaDatabase } from './database.ts';
import { Store } from './store.ts';
import type { PendingCommand } from './store.ts';

const EAGER_KINDS: RecordKind[] = [
  'user',
  'team',
  'label',
  'project',
  'view',
  'favorite',
  'notification',
  'task',
  'pullRequest',
  'reviewRequests',
];
const LAZY_KINDS: ReadonlySet<RecordKind> = new Set(['description', 'thread']);
const RECONNECT_MIN_MS = 500;
const RECONNECT_MAX_MS = 15_000;
const FRESH_MS = 15_000;

export type ConnectionState = 'connecting' | 'online' | 'offline';

export interface ReplicaEvents {
  refused(command: Command, message: string): void;
  sessionChanged(): void;
  signedOut(): void;
}

interface Timing {
  sendAfter: number;
}

export class Replica {
  readonly store: Store;
  readonly session: SessionInfo;
  readonly #events: ReplicaEvents;
  readonly #databaseName: string;
  readonly #statusListeners = new Set<() => void>();
  readonly #inFlight = new Set<string>();
  readonly #timing = new Map<string, Timing>();
  readonly #opened = new Map<string, number>();
  #database: ReplicaDatabase | null = null;
  #isLeader = false;
  #writing: Promise<void> = Promise.resolve();
  #cursor = 0;
  #socket: WebSocket | undefined;
  #reconnectDelay = RECONNECT_MIN_MS;
  #pulling: Promise<void> | undefined;
  #pullAgain = false;
  #focus: string[] = [];
  #flushTimer: ReturnType<typeof setTimeout> | undefined;
  #isClosed = false;
  #status: { connection: ConnectionState; isLoaded: boolean } = { connection: 'connecting', isLoaded: false };

  constructor(session: SessionInfo, events: ReplicaEvents) {
    this.session = session;
    this.#events = events;
    this.#databaseName = databaseNameOf(session);
    this.store = new Store({ userId: session.userId, userName: session.person.name });
  }

  async start(): Promise<void> {
    this.#database = await ReplicaDatabase.open(this.#databaseName);
    if (this.#database) {
      const [cursor, outbox, ...kinds] = await Promise.all([
        this.#database.cursor(),
        this.#database.readOutbox(),
        ...EAGER_KINDS.map((kind) => this.#database?.readKind(kind) ?? []),
      ]);
      kinds.forEach((lines) => this.store.receive(lines));
      this.#cursor = cursor;
      this.store.begin(outbox);
      this.#setStatus({ isLoaded: cursor > 0 });
    }
    this.#lead();
    this.#connect();
    void this.#pull();
    this.#flush();
    window.addEventListener('online', this.#resume);
    document.addEventListener('visibilitychange', this.#resume);
  }

  stop(): void {
    this.#isClosed = true;
    window.removeEventListener('online', this.#resume);
    document.removeEventListener('visibilitychange', this.#resume);
    this.#socket?.close();
  }

  get status(): { connection: ConnectionState; isLoaded: boolean } {
    return this.#status;
  }

  onStatus = (listener: () => void): (() => void) => {
    this.#statusListeners.add(listener);
    return () => this.#statusListeners.delete(listener);
  };

  run(commands: Command[], delayMs = 0): PendingCommand[] {
    const pending = commands.map((command): PendingCommand => ({ id: crypto.randomUUID(), command }));
    pending.forEach(({ id }) => this.#timing.set(id, { sendAfter: Date.now() + delayMs }));
    this.store.begin(pending);
    void this.#database?.addToOutbox(pending);
    this.#flush();
    return pending;
  }

  withdraw(commandId: string): boolean {
    if (this.#inFlight.has(commandId) || !this.store.pending.some(({ id }) => id === commandId)) {
      return false;
    }
    this.store.settle(commandId, [], null);
    void this.#database?.removeFromOutbox(commandId);
    return true;
  }

  focus(projectIds: string[]): void {
    this.#focus = projectIds;
    this.#sendFocus();
  }

  async prepareTask(id: string): Promise<void> {
    const taskId = this.store.realId(id);
    const missing = [...LAZY_KINDS].filter((kind) => !this.store.has(kind, taskId));
    await this.#writing;
    const lines = await Promise.all(missing.map((kind) => this.#database?.read(kind, taskId)));
    this.store.receive(lines.filter((line) => line !== undefined));
  }

  async openTask(id: string, force = false): Promise<void> {
    const taskId = this.store.realId(id);
    if (taskId.startsWith('new-') || (!force && Date.now() - (this.#opened.get(taskId) ?? 0) < FRESH_MS)) {
      return;
    }
    this.#opened.set(taskId, Date.now());
    try {
      this.#receive(await api.openTask(taskId), null, true);
    } catch (error) {
      this.#opened.delete(taskId);
      this.#handleFailure(error);
      throw error;
    }
  }

  async loadSubIssues(taskIds: string[]): Promise<void> {
    this.#receive(await api.loadSubIssues(taskIds), null, true);
  }

  async upload(id: string, file: File): Promise<void> {
    this.#receive(await api.upload(this.store.realId(id), file), null, true);
  }

  readonly #resume = (): void => {
    if (document.visibilityState === 'visible') {
      if (!this.#socket) {
        this.#connect();
      }
      void this.#pull();
      this.#flush();
    }
  };

  #setStatus(change: Partial<Replica['status']>): void {
    this.#status = { ...this.#status, ...change };
    this.#statusListeners.forEach((listener) => listener());
  }

  #lead(): void {
    if (!navigator.locks) {
      this.#isLeader = true;
      return;
    }
    void navigator.locks.request(`${this.#databaseName}:writer`, async () => {
      this.#cursor = Math.min(this.#cursor, (await this.#database?.cursor()) ?? 0);
      this.#isLeader = true;
      void this.#pull();
      await new Promise<never>(() => {});
    });
  }

  #connect(): void {
    if (this.#isClosed) {
      return;
    }
    const socket = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/api/live`);
    this.#socket = socket;
    socket.addEventListener('open', () => {
      this.#reconnectDelay = RECONNECT_MIN_MS;
      this.#setStatus({ connection: 'online' });
      this.#sendFocus();
      void this.#pull();
      this.#flush();
    });
    socket.addEventListener('message', ({ data }: MessageEvent<string>) => {
      const message: LiveMessage = JSON.parse(data);
      if (message.type === 'signedOut') {
        this.#events.signedOut();
      } else if (message.type === 'sessionChanged') {
        this.#events.sessionChanged();
      } else {
        void this.#pull();
      }
    });
    socket.addEventListener('close', () => {
      this.#socket = undefined;
      if (this.#isClosed) {
        return;
      }
      this.#setStatus({ connection: 'offline' });
      setTimeout(() => this.#socket ?? this.#connect(), this.#reconnectDelay);
      this.#reconnectDelay = Math.min(this.#reconnectDelay * 2, RECONNECT_MAX_MS);
    });
  }

  #sendFocus(): void {
    if (this.#socket?.readyState === WebSocket.OPEN) {
      this.#socket.send(JSON.stringify({ projectIds: this.#focus }));
    }
  }

  async #pull(): Promise<void> {
    if (this.#pulling) {
      this.#pullAgain = true;
      return this.#pulling;
    }
    this.#pulling = this.#pullOnce().finally(() => {
      this.#pulling = undefined;
      if (this.#pullAgain) {
        this.#pullAgain = false;
        void this.#pull();
      }
    });
    return this.#pulling;
  }

  async #pullOnce(): Promise<void> {
    try {
      for await (const chunk of api.pull(this.#cursor)) {
        const lines = chunk.filter((line) => 'kind' in line);
        const cursor = chunk.find((line) => 'cursor' in line)?.cursor ?? null;
        this.#receive(lines, cursor, false);
      }
      this.#setStatus({ isLoaded: true });
    } catch (error) {
      this.#handleFailure(error);
    }
  }

  #receive(lines: RecordLine[], cursor: number | null, includeLazy: boolean): void {
    const inMemory = includeLazy
      ? lines
      : lines.filter(({ kind, id }) => !LAZY_KINDS.has(kind) || this.store.has(kind, id) || !this.#isLeader);
    this.store.receive(inMemory);
    if (cursor !== null) {
      this.#cursor = cursor;
    }
    const database = this.#database;
    if (database && this.#isLeader) {
      this.#writing = this.#writing
        .then(() => database.write(lines, cursor))
        .catch((error: unknown) => console.warn('the local copy could not be written', error));
    }
  }

  #flush(): void {
    clearTimeout(this.#flushTimer);
    const waiting = this.store.pending.filter(({ id }) => !this.#inFlight.has(id));
    const now = Date.now();
    const due = waiting.filter(({ id }) => (this.#timing.get(id)?.sendAfter ?? 0) <= now);
    const next = Math.min(...waiting.map(({ id }) => this.#timing.get(id)?.sendAfter ?? 0).filter((time) => time > now));
    if (Number.isFinite(next)) {
      this.#flushTimer = setTimeout(() => this.#flush(), next - now);
    }
    if (due.length > 0) {
      void this.#send(due);
    }
  }

  async #send(commands: PendingCommand[]): Promise<void> {
    commands.forEach(({ id }) => this.#inFlight.add(id));
    try {
      const outcomes = await api.run(commands);
      outcomes.forEach((outcome) => this.#settle(outcome));
    } catch (error) {
      commands.forEach(({ id }) => this.#inFlight.delete(id));
      if (error instanceof ApiError && error.status === 400) {
        commands.forEach(({ id }) => this.#settle({ id, ok: false, message: error.message, retry: false }));
      } else {
        this.#retryLater(commands.map(({ id }) => id));
        this.#handleFailure(error);
      }
    }
  }

  #settle(outcome: CommandOutcome): void {
    this.#inFlight.delete(outcome.id);
    const command = this.store.pending.find(({ id }) => id === outcome.id)?.command;
    if (!command) {
      return;
    }
    if (!outcome.ok && outcome.retry) {
      this.#retryLater([outcome.id]);
      return;
    }
    this.#timing.delete(outcome.id);
    void this.#database?.removeFromOutbox(outcome.id);
    const lines = outcome.ok ? outcome.lines : [];
    this.store.settle(outcome.id, lines, outcome.ok ? createdBy(command, outcome.createdId) : null);
    this.#receive(lines, null, false);
    if (!outcome.ok) {
      this.#events.refused(command, outcome.message);
    }
  }

  #retryLater(commandIds: string[]): void {
    commandIds.forEach((id) => this.#timing.set(id, { sendAfter: Date.now() + this.#reconnectDelay }));
    this.#reconnectDelay = Math.min(this.#reconnectDelay * 2, RECONNECT_MAX_MS);
    this.#flush();
  }

  #handleFailure(error: unknown): void {
    if (error instanceof ApiError && error.status === 401) {
      this.#events.signedOut();
    }
  }
}

function createdBy(command: Command, createdId: string | null): { temporaryId: string; id: string } | null {
  if (createdId === null) {
    return null;
  }
  if (command.type === 'createTask') {
    return { temporaryId: command.taskId, id: createdId };
  }
  return command.type === 'addComment' ? { temporaryId: command.commentId, id: createdId } : null;
}

export function databaseNameOf({ provider, workspace, userId }: SessionInfo): string {
  return `vinyasa:${provider.id}:${workspace.id}:${userId}`;
}
