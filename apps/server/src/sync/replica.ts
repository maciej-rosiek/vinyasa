import type { PullLine, RecordKind, RecordLine, RecordTypes, Task } from '@vinyasa/core';
import { RECORD_KINDS } from '@vinyasa/core';
import { z } from 'zod';
import { readRow, readRows, write } from '../storage/index.ts';
import type { Database, Queries } from '../storage/index.ts';
import { Draft } from './draft.ts';
import { keyOf, parseRecord, readGrants, readStored } from './records.ts';
import type { RecordKey } from './records.ts';
import { projectScope } from './scopes.ts';

const PULL_ORDER: RecordKind[] = ['user', 'team', 'label', 'project', 'view', 'favorite', 'notification', 'task', 'description', 'thread'];

const revisionRow = z.object({ value: z.number() });
const lastRevisionRow = z.object({ value: z.number().nullable() });
const pulledRow = z.object({ kind: z.enum(RECORD_KINDS), id: z.string(), revision: z.number(), data: z.string().nullable() });

const LAST_REVISION = `SELECT max(revision) AS value FROM (
  SELECT max(revision) AS revision FROM entries UNION ALL SELECT max(revision) FROM grants UNION ALL SELECT max(revision) FROM records
) AS revisions`;

const PULL = `
  WITH changed AS (
    SELECT e.kind AS kind, e.id AS id, max(e.revision) AS revision
    FROM grants g CROSS JOIN entries e
    WHERE g.replica = ? AND g.user_id = ? AND e.replica = g.replica AND e.scope = g.scope
      AND e.revision > CASE WHEN g.revision > CAST(? AS BIGINT) THEN 0 ELSE CAST(? AS BIGINT) END
    GROUP BY e.kind, e.id
  )
  SELECT c.kind AS kind, c.id AS id, coalesce(r.revision, c.revision) AS revision,
    CASE WHEN EXISTS (
      SELECT 1 FROM entries v CROSS JOIN grants w
      WHERE v.replica = ? AND v.kind = c.kind AND v.id = c.id AND v.active = 1
        AND w.replica = v.replica AND w.user_id = ? AND w.scope = v.scope AND w.active = 1
    ) THEN r.data END AS data
  FROM changed c
  LEFT JOIN records r ON r.replica = ? AND r.kind = c.kind AND r.id = c.id
  ORDER BY CASE c.kind ${PULL_ORDER.map((kind, index) => `WHEN '${kind}' THEN ${index}`).join(' ')} END`;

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
    const last = await readRow(database, lastRevisionRow, LAST_REVISION);
    const sql = 'INSERT INTO revisions (replica, value) VALUES (?, ?) ON CONFLICT (replica) DO NOTHING';
    await write(database, sql, id, last?.value ?? Date.now());
    return new Replica(id, database, announce);
  }

  async change<T>(work: (draft: Draft) => Promise<T>): Promise<T> {
    const { result, draft } = await this.#database.transaction(async (queries) => {
      const draft = new Draft(queries, this.id, await this.#nextRevision(queries));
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

  async read<Kind extends RecordKind>(kind: Kind, id: string): Promise<RecordTypes[Kind] | null> {
    const data = (await readStored(this.#database, this.id, [{ kind, id }])).get(keyOf({ kind, id }))?.data;
    return data ? parseRecord<Kind>(data) : null;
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
    const current = await readRow(this.#database, revisionRow, 'SELECT value FROM revisions WHERE replica = ?', this.id);
    const rows = await readRows(this.#database, pulledRow, PULL, this.id, userId, cursor, cursor, this.id, userId, this.id);
    const grants = await this.grantsOf(userId);
    const lines = rows.filter(({ data }) => cursor > 0 || data !== null).map((row) => recordLine(row, grants));
    return [...lines, { cursor: current?.value ?? 0 }];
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

  async #nextRevision(queries: Queries): Promise<number> {
    const sql = 'UPDATE revisions SET value = value + 1 WHERE replica = ? RETURNING value';
    const next = await readRow(queries, revisionRow, sql, this.id);
    if (!next) {
      throw new Error(`the replica ${this.id} has no revision`);
    }
    return next.value;
  }
}

function recordLine(row: z.infer<typeof pulledRow>, grants: ReadonlySet<string>): RecordLine {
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
