import type { PullRequest, RecordKind, RecordTypes, Task } from '@vinyasa/core';
import type { Records } from '@vinyasa/lists';
import type { Member } from './member.ts';
import type { MemberRecords } from './member-records.ts';

export interface OwnRecords {
  member: Member;
  records: MemberRecords;
}

export class JoinedRecords implements Records {
  readonly #workspaces: readonly OwnRecords[];
  readonly #home: MemberRecords;

  constructor(workspaces: readonly OwnRecords[], home: MemberRecords) {
    this.#workspaces = workspaces;
    this.#home = home;
  }

  get<Kind extends RecordKind>(kind: Kind, id: string): RecordTypes[Kind] | undefined {
    return this.#all()
      .map((records) => records.get(kind, id))
      .find((record) => record !== undefined);
  }

  all<Kind extends RecordKind>(kind: Kind): RecordTypes[Kind][] {
    return this.#all().flatMap((records) => records.all(kind));
  }

  tasksIn(projectId: string): Task[] {
    return this.#workspaces.flatMap(({ records }) => records.tasksIn(projectId));
  }

  childrenOf(parentId: string): Task[] {
    return this.#workspaces.flatMap(({ records }) => records.childrenOf(parentId));
  }

  pullRequestsOf(taskId: string): PullRequest[] {
    return this.#home.pullRequestsOf(taskId);
  }

  memberOf(kind: RecordKind, id: string): Member | undefined {
    return this.#workspaces.find(({ records }) => records.get(kind, id) !== undefined)?.member;
  }

  of(member: Member): MemberRecords | undefined {
    return this.#workspaces.find(({ member: candidate }) => candidate.replica === member.replica)?.records;
  }

  async refresh(): Promise<void> {
    await Promise.all(this.#all().map((records) => records.refresh()));
  }

  #all(): MemberRecords[] {
    return [...this.#workspaces.map(({ records }) => records), this.#home];
  }
}
