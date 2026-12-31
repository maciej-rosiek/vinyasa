import { isOpenPullRequest } from '@vinyasa/core';
import type { Command, PullRequest, RecordKind, RecordLine, RecordTypes, Task } from '@vinyasa/core';
import { projections, touchedRecords } from './overlay.ts';
import type { OverlayContext, RecordKey } from './overlay.ts';

export interface PendingCommand {
  id: string;
  command: Command;
}

type RevisionedMaps = { [Kind in RecordKind]: Map<string, { revision: number; data: RecordTypes[Kind] }> };
type ViewMaps = { [Kind in RecordKind]: Map<string, RecordTypes[Kind]> };
type Listener = () => void;

const NO_PULL_REQUESTS: readonly PullRequest[] = [];

export class Store {
  readonly #base: RevisionedMaps = {
    user: new Map(),
    team: new Map(),
    label: new Map(),
    project: new Map(),
    task: new Map(),
    description: new Map(),
    thread: new Map(),
    notification: new Map(),
    view: new Map(),
    favorite: new Map(),
    pullRequest: new Map(),
    reviewRequests: new Map(),
  };
  readonly #view: ViewMaps = {
    user: new Map(),
    team: new Map(),
    label: new Map(),
    project: new Map(),
    task: new Map(),
    description: new Map(),
    thread: new Map(),
    notification: new Map(),
    view: new Map(),
    favorite: new Map(),
    pullRequest: new Map(),
    reviewRequests: new Map(),
  };
  readonly #versions: Record<RecordKind, number> = {
    user: 0,
    team: 0,
    label: 0,
    project: 0,
    task: 0,
    description: 0,
    thread: 0,
    notification: 0,
    view: 0,
    favorite: 0,
    pullRequest: 0,
    reviewRequests: 0,
  };
  readonly #kindListeners = new Map<RecordKind, Set<Listener>>();
  readonly #recordListeners = new Map<string, Set<Listener>>();
  readonly #tasksByProject = new Map<string, Set<string>>();
  readonly #tasksByParent = new Map<string, Set<string>>();
  readonly #pullRequestsByTask = new Map<string, readonly PullRequest[]>();
  readonly #aliases = new Map<string, string>();
  readonly #context: OverlayContext;
  #pending: PendingCommand[] = [];

  constructor({ userId, userName }: { userId: string; userName: string }) {
    this.#context = { userId, userName, read: (kind, id) => this.get(kind, id) };
  }

  get pending(): readonly PendingCommand[] {
    return this.#pending;
  }

  get<Kind extends RecordKind>(kind: Kind, id: string): RecordTypes[Kind] | undefined {
    const map: Map<string, RecordTypes[Kind]> = this.#view[kind];
    return map.get(this.realId(id));
  }

  all<Kind extends RecordKind>(kind: Kind): RecordTypes[Kind][] {
    const map: Map<string, RecordTypes[Kind]> = this.#view[kind];
    return [...map.values()];
  }

  has(kind: RecordKind, id: string): boolean {
    return this.#view[kind].has(this.realId(id));
  }

  tasksIn(projectId: string): Task[] {
    return this.#tasksWithIds(this.#tasksByProject.get(projectId));
  }

  childrenOf(parentId: string): Task[] {
    return this.#tasksWithIds(this.#tasksByParent.get(this.realId(parentId)));
  }

  pullRequestsOf(taskId: string): readonly PullRequest[] {
    return this.#pullRequestsByTask.get(this.realId(taskId)) ?? NO_PULL_REQUESTS;
  }

  onPullRequestsOf(taskId: string, listener: Listener): () => void {
    return subscribe(this.#recordListeners, pullRequestsKey(this.realId(taskId)), listener);
  }

  realId(id: string): string {
    return this.#aliases.get(id) ?? id;
  }

  version(kind: RecordKind): number {
    return this.#versions[kind];
  }

  onKind(kind: RecordKind, listener: Listener): () => void {
    return subscribe(this.#kindListeners, kind, listener);
  }

  onRecord(kind: RecordKind, id: string, listener: Listener): () => void {
    return subscribe(this.#recordListeners, `${kind}/${this.realId(id)}`, listener);
  }

  receive(lines: readonly RecordLine[]): void {
    this.#refresh(this.#writeBase(lines));
  }

  begin(pending: PendingCommand[]): void {
    this.#pending = [...this.#pending, ...pending];
    this.#refresh(pending.flatMap(({ command }) => touchedRecords(command)));
  }

  settle(commandId: string, lines: readonly RecordLine[], created: { temporaryId: string; id: string } | null): void {
    const settled = this.#pending.find(({ id }) => id === commandId);
    if (!settled) {
      return;
    }
    const touched = touchedRecords(settled.command);
    this.#pending = this.#pending.filter(({ id }) => id !== commandId);
    if (created) {
      const waiting = this.#pending.flatMap(({ command }) => touchedRecords(command));
      this.#aliases.set(created.temporaryId, created.id);
      this.#pending = this.#pending.map((pending) => ({ ...pending, command: withRealId(pending.command, created) }));
      waiting.push(...this.#pending.flatMap(({ command }) => touchedRecords(command)));
      touched.push(...waiting);
    }
    this.#refresh([...touched, ...this.#writeBase(lines)]);
    if (created) {
      this.#notifyRecord('task', created.temporaryId);
    }
  }

  #writeBase(lines: readonly RecordLine[]): RecordKey[] {
    return lines.flatMap((line) => {
      const base = this.#base[line.kind];
      const known = base.get(line.id);
      if (known && known.revision > line.revision) {
        return [];
      }
      this.#setBase(line);
      return [{ kind: line.kind, id: line.id }];
    });
  }

  #setBase<Kind extends RecordKind>(line: { kind: Kind; id: string; revision: number; data: RecordTypes[Kind] | null }): void {
    const base: Map<string, { revision: number; data: RecordTypes[Kind] }> = this.#base[line.kind];
    if (line.data === null) {
      base.delete(line.id);
    } else {
      base.set(line.id, { revision: line.revision, data: line.data });
    }
  }

  #refresh(keys: RecordKey[]): void {
    const pendingByRecord = this.#pendingByRecord();
    const changedKinds = new Set<RecordKind>();
    const changedRecords = new Set<string>();
    for (const { kind, id } of keys) {
      const previous = kind === 'pullRequest' ? this.#view.pullRequest.get(id) : undefined;
      if (this.#refreshRecord(kind, id, pendingByRecord.get(`${kind}/${id}`) ?? [])) {
        changedKinds.add(kind);
        changedRecords.add(`${kind}/${id}`);
        if (kind === 'pullRequest') {
          this.#linkPullRequest(id, previous).forEach((taskId) => changedRecords.add(pullRequestsKey(taskId)));
        }
      }
    }
    changedKinds.forEach((kind) => {
      this.#versions[kind] += 1;
    });
    changedRecords.forEach((key) => this.#recordListeners.get(key)?.forEach((listener) => listener()));
    changedKinds.forEach((kind) => this.#kindListeners.get(kind)?.forEach((listener) => listener()));
  }

  #pendingByRecord(): Map<string, Command[]> {
    const byRecord = new Map<string, Command[]>();
    for (const { command } of this.#pending) {
      for (const { kind, id } of touchedRecords(command)) {
        const key = `${kind}/${id}`;
        const commands = byRecord.get(key);
        if (commands) {
          commands.push(command);
        } else {
          byRecord.set(key, [command]);
        }
      }
    }
    return byRecord;
  }

  #refreshRecord<Kind extends RecordKind>(kind: Kind, id: string, commands: Command[]): boolean {
    const base: Map<string, { revision: number; data: RecordTypes[Kind] }> = this.#base[kind];
    const view: Map<string, RecordTypes[Kind]> = this.#view[kind];
    const project = projections[kind];
    const previous = view.get(id);
    const next = commands.reduce<RecordTypes[Kind] | undefined>(
      (current, command) => project(command, id, current, this.#context),
      base.get(id)?.data,
    );
    if (previous === next) {
      return false;
    }
    if (next === undefined) {
      view.delete(id);
    } else {
      view.set(id, next);
    }
    if (kind === 'task') {
      this.#reindex(id);
    }
    return true;
  }

  #linkPullRequest(id: string, previous: PullRequest | undefined): Set<string> {
    const current = this.#view.pullRequest.get(id);
    const taskIds = new Set([...(previous?.taskIds ?? []), ...(current?.taskIds ?? [])]);
    for (const taskId of taskIds) {
      const others = (this.#pullRequestsByTask.get(taskId) ?? []).filter((other) => other.id !== id);
      const linked = current?.taskIds.includes(taskId) ? [...others, current].toSorted(openAndLatestFirst) : others;
      if (linked.length === 0) {
        this.#pullRequestsByTask.delete(taskId);
      } else {
        this.#pullRequestsByTask.set(taskId, linked);
      }
    }
    return taskIds;
  }

  readonly #indexed = new Map<string, { projectIds: string[]; parentId: string | null }>();

  #reindex(id: string): void {
    const task = this.#view.task.get(id);
    const previous = this.#indexed.get(id);
    previous?.projectIds.forEach((projectId) => this.#tasksByProject.get(projectId)?.delete(id));
    if (previous?.parentId) {
      this.#tasksByParent.get(previous.parentId)?.delete(id);
    }
    if (!task) {
      this.#indexed.delete(id);
      return;
    }
    const projectIds = task.placements.map(({ projectId }) => projectId);
    projectIds.forEach((projectId) => addTo(this.#tasksByProject, projectId, id));
    if (task.parentId !== null) {
      addTo(this.#tasksByParent, task.parentId, id);
    }
    this.#indexed.set(id, { projectIds, parentId: task.parentId });
  }

  #tasksWithIds(ids: ReadonlySet<string> | undefined): Task[] {
    return [...(ids ?? [])].flatMap((id) => this.#view.task.get(id) ?? []);
  }

  #notifyRecord(kind: RecordKind, id: string): void {
    this.#recordListeners.get(`${kind}/${id}`)?.forEach((listener) => listener());
  }
}

function pullRequestsKey(taskId: string): string {
  return `pullRequestsOf/${taskId}`;
}

function openAndLatestFirst(left: PullRequest, right: PullRequest): number {
  return Number(isOpenPullRequest(right)) - Number(isOpenPullRequest(left)) || right.createdAt.localeCompare(left.createdAt);
}

function withRealId(command: Command, { temporaryId, id }: { temporaryId: string; id: string }): Command {
  return JSON.parse(JSON.stringify(command, (_key, value: unknown) => (value === temporaryId ? id : value)));
}

function addTo(index: Map<string, Set<string>>, key: string, id: string): void {
  const ids = index.get(key);
  if (ids) {
    ids.add(id);
  } else {
    index.set(key, new Set([id]));
  }
}

function subscribe<Key>(listeners: Map<Key, Set<Listener>>, key: Key, listener: Listener): () => void {
  const own = listeners.get(key) ?? new Set();
  listeners.set(key, own);
  own.add(listener);
  return () => {
    own.delete(listener);
    if (own.size === 0) {
      listeners.delete(key);
    }
  };
}
