import type { PullLine, RecordKind, RecordLine, RecordTypes, Task } from '@vinyasa/core';
import { findOne, tables } from '../storage/index.ts';
import type { ChangedRecord, Database, Row, Table } from '../storage/index.ts';
import { Draft } from './draft.ts';
import { keyOf, parseRecord, readGrants, readStored } from './records.ts';
import type { RecordKey } from './records.ts';
import { projectScope } from './scopes.ts';

const PULL_ORDER: RecordKind[] = [
  'user',
  'team',
  'label',
  'project',
  'view',
  'favorite',
  'notification',
  'task',
  'description',
  'thread',
  'pullRequest',
  'reviewRequests',
];

export class Replica {
  readonly id: string;
  readonly #database: Database;
  readonly #announce: (scopes: ReadonlySet<string>) => void;
  readonly #knownGrants = new Map<string, ReadonlySet<string>>();

  private constructor(id: string, database: Database, announce: (scopes: ReadonlySet<string>) => void) {
    this.id = id;
    this.#database = database;
    this.#announce = announce;
  }

  static async open(id: string, database: Database, announce: (scopes: ReadonlySet<string>) => void): Promise<Replica> {
    if (!(await findOne(database, tables.revisions, { replica: id }))) {
      await database.upsert(tables.revisions, [{ replica: id, value: await firstRevision(database) }], []);
    }
    return new Replica(id, database, announce);
  }

  async change<T>(work: (draft: Draft) => Promise<T>): Promise<T> {
    const { result, draft } = await this.#database.transaction(async (queries) => {
      const draft = new Draft(queries, this.id, await queries.nextRevision(this.id));
      const result = await work(draft);
      await draft.save();
      return { result, draft };
    });
    draft.newGrants.forEach((scopes, userId) => this.#knownGrants.set(userId, scopes));
    if (draft.touchedScopes.size > 0) {
      this.#announce(draft.touchedScopes);
    }
    return result;
  }

  async erase(userIds: readonly string[]): Promise<void> {
    await this.change(async (draft) => {
      for (const userId of userIds) {
        await draft.setGrants(userId, new Set());
      }
      await draft.queries.remove(tables.records, { replica: this.id });
      await draft.queries.remove(tables.entries, { replica: this.id });
      await draft.queries.remove(tables.commandOutcomes, { replica: this.id });
    });
  }

  async read<Kind extends RecordKind>(kind: Kind, id: string): Promise<RecordTypes[Kind] | null> {
    const data = (await readStored(this.#database, this.id, [{ kind, id }])).get(keyOf({ kind, id }))?.data;
    return data ? parseRecord<Kind>(data) : null;
  }

  async readIn<Kind extends RecordKind>(kind: Kind, scopes: readonly string[]): Promise<RecordTypes[Kind][]> {
    const entries = await this.#database.find(tables.entries, { replica: this.id, kind, active: 1, scope: { in: scopes } });
    const stored = await readStored(
      this.#database,
      this.id,
      entries.map(({ id }) => ({ kind, id })),
    );
    return [...stored.values()].flatMap(({ data }) => (data === null ? [] : [parseRecord<Kind>(data)]));
  }

  async isShared(kind: RecordKind, id: string): Promise<boolean> {
    const stored = await readStored(this.#database, this.id, [{ kind, id }]);
    return (stored.get(keyOf({ kind, id }))?.scopes.size ?? 0) > 0;
  }

  grantsOf(userId: string): Promise<ReadonlySet<string>> {
    return readGrants(this.#database, this.id, userId);
  }

  knownGrantsOf(userId: string): ReadonlySet<string> {
    return this.#knownGrants.get(userId) ?? new Set();
  }

  async learnGrantsOf(userId: string): Promise<void> {
    if (!this.#knownGrants.has(userId)) {
      const grants = await this.grantsOf(userId);
      this.#knownGrants.set(userId, this.#knownGrants.get(userId) ?? grants);
    }
  }

  async pull(userId: string, cursor: number): Promise<PullLine[]> {
    const { revision, records } = await this.#database.changesSince(this.id, userId, cursor);
    const grants = await this.grantsOf(userId);
    const inOrder = Map.groupBy(records, ({ kind }) => kind);
    const lines = PULL_ORDER.flatMap((kind) => inOrder.get(kind) ?? [])
      .filter(({ data }) => cursor > 0 || data !== null)
      .map((record) => recordLine(record, grants));
    return [...lines, { cursor: revision }];
  }

  async linesFor(userId: string, keys: readonly RecordKey[]): Promise<RecordLine[]> {
    const grants = await this.grantsOf(userId);
    const stored = await readStored(this.#database, this.id, keys);
    return keys.flatMap((key) => {
      const record = stored.get(keyOf(key));
      if (!record || record.data === null) {
        return [];
      }
      const data = record.scopes.isDisjointFrom(grants) ? null : record.data;
      return [recordLine({ ...key, revision: record.revision, data }, grants)];
    });
  }
}

async function firstRevision(database: Database): Promise<number> {
  const stored = [
    await newestRevision(database, tables.entries),
    await newestRevision(database, tables.grants),
    await newestRevision(database, tables.records),
  ];
  return Math.max(...stored) || Date.now();
}

async function newestRevision<R extends Row & { revision: number }>(database: Database, table: Table<R>): Promise<number> {
  const [newest] = await database.find(table, {}, { orderBy: 'revision', descending: true, limit: 1 });
  return newest?.revision ?? 0;
}

function recordLine(row: ChangedRecord, grants: ReadonlySet<string>): RecordLine {
  const base = { id: row.id, revision: row.revision };
  const { kind, data } = row;
  if (data === null) {
    return { ...base, kind, data: null };
  }
  if (kind === 'task') {
    return { ...base, kind, data: visibleTask(parseRecord<'task'>(data), grants) };
  }
  return JSON.parse(`{"id":${JSON.stringify(row.id)},"revision":${row.revision},"kind":"${kind}","data":${data}}`);
}

function visibleTask(task: Task, grants: ReadonlySet<string>): Task {
  const placements = task.placements.filter(({ projectId }) => grants.has(projectScope(projectId)));
  return placements.length === task.placements.length ? task : { ...task, placements };
}
