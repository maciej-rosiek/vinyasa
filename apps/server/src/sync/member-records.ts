import type { PullRequest, RecordKind, RecordTypes, Task } from '@vinyasa/core';
import type { Records } from '@vinyasa/lists';
import type { Reader } from './member.ts';

const MAX_MEMBERS = 50;
const IDLE_MS = 900_000;

type Maps = { [Kind in RecordKind]: Map<string, RecordTypes[Kind]> };

export class MemberRecords implements Records {
  readonly #member: Reader;
  readonly #maps: Maps = {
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
  #children: Map<string, Task[]> | null = null;
  #pullRequests: Map<string, PullRequest[]> | null = null;
  #cursor = 0;
  #refreshing: Promise<void> = Promise.resolve();

  constructor(member: Reader) {
    this.#member = member;
  }

  get<Kind extends RecordKind>(kind: Kind, id: string): RecordTypes[Kind] | undefined {
    const map: Map<string, RecordTypes[Kind]> = this.#maps[kind];
    return map.get(id);
  }

  all<Kind extends RecordKind>(kind: Kind): RecordTypes[Kind][] {
    const map: Map<string, RecordTypes[Kind]> = this.#maps[kind];
    return [...map.values()];
  }

  tasksIn(projectId: string): Task[] {
    return this.all('task').filter(({ placements }) => placements.some((placement) => placement.projectId === projectId));
  }

  childrenOf(parentId: string): Task[] {
    this.#children ??= Map.groupBy(
      this.all('task').filter(({ parentId: id }) => id !== null),
      ({ parentId: id }) => id ?? '',
    );
    return this.#children.get(parentId) ?? [];
  }

  pullRequestsOf(taskId: string): PullRequest[] {
    if (this.#pullRequests === null) {
      this.#pullRequests = new Map();
      for (const pullRequest of this.all('pullRequest')) {
        for (const id of pullRequest.taskIds) {
          this.#pullRequests.set(id, [...(this.#pullRequests.get(id) ?? []), pullRequest]);
        }
      }
    }
    return this.#pullRequests.get(taskId) ?? [];
  }

  refresh(): Promise<void> {
    const next = this.#refreshing.catch(() => undefined).then(() => this.#pull());
    this.#refreshing = next;
    return next;
  }

  async #pull(): Promise<void> {
    const { replica, userId } = this.#member;
    for (const line of await replica.pull(userId, this.#cursor)) {
      if ('cursor' in line) {
        this.#cursor = line.cursor;
      } else {
        this.#set(line);
      }
    }
    this.#children = null;
    this.#pullRequests = null;
  }

  #set<Kind extends RecordKind>({ kind, id, data }: { kind: Kind; id: string; data: RecordTypes[Kind] | null }): void {
    const map: Map<string, RecordTypes[Kind]> = this.#maps[kind];
    if (data === null) {
      map.delete(id);
    } else {
      map.set(id, data);
    }
  }
}

export class RecordsOfMembers {
  readonly #known = new Map<string, { records: MemberRecords; usedAt: number }>();

  async of(member: Reader): Promise<MemberRecords> {
    const key = `${member.replica.id}/${member.userId}`;
    const records = this.#known.get(key)?.records ?? new MemberRecords(member);
    this.#known.delete(key);
    this.#known.set(key, { records, usedAt: Date.now() });
    this.#forgetIdle();
    await records.refresh();
    return records;
  }

  #forgetIdle(): void {
    for (const [key, { usedAt }] of this.#known) {
      if (this.#known.size > MAX_MEMBERS || usedAt < Date.now() - IDLE_MS) {
        this.#known.delete(key);
      }
    }
  }
}
