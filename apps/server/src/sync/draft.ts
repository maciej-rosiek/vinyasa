import type { RecordKind, RecordTypes } from '@vinyasa/core';
import { z } from 'zod';
import { batchesOf, placeholders, readRows, write } from '../storage/index.ts';
import type { Queries, SqlValue } from '../storage/index.ts';
import { keyOf, parseRecord, readGrants, readStored } from './records.ts';
import type { RecordKey, StoredRecord } from './records.ts';

const idRow = z.object({ id: z.string() });

interface EntryChange extends RecordKey {
  scope: string;
  isActive: boolean;
}

interface GrantChange {
  userId: string;
  scope: string;
  isActive: boolean;
}

export class Draft {
  readonly queries: Queries;
  readonly touchedScopes = new Set<string>();
  readonly newGrants = new Map<string, ReadonlySet<string>>();
  readonly #replicaId: string;
  readonly #revision: number;
  readonly #known = new Map<string, StoredRecord>();
  readonly #changedRecords = new Map<string, RecordKey & { data: string }>();
  readonly #changedEntries = new Map<string, EntryChange>();
  readonly #changedGrants = new Map<string, GrantChange>();

  constructor(queries: Queries, replicaId: string, revision: number) {
    this.queries = queries;
    this.#replicaId = replicaId;
    this.#revision = revision;
  }

  async prefetch(keys: readonly RecordKey[]): Promise<void> {
    const missing = keys.filter((key) => !this.#known.has(keyOf(key)));
    const stored = await readStored(this.queries, this.#replicaId, missing);
    stored.forEach((record, key) => this.#known.set(key, record));
  }

  async read<Kind extends RecordKind>(kind: Kind, id: string): Promise<RecordTypes[Kind] | null> {
    const { data } = await this.#stored({ kind, id });
    return data === null ? null : parseRecord<Kind>(data);
  }

  async put<Kind extends RecordKind>(kind: Kind, record: RecordTypes[Kind]): Promise<void> {
    const key = { kind, id: record.id };
    const stored = await this.#stored(key);
    const data = JSON.stringify(record);
    if (stored.data === data) {
      return;
    }
    stored.data = data;
    this.#changedRecords.set(keyOf(key), { ...key, data });
    stored.scopes.forEach((scope) => this.#setEntry(scope, key, true));
  }

  async scopesOf(kind: RecordKind, id: string): Promise<ReadonlySet<string>> {
    return new Set((await this.#stored({ kind, id })).scopes);
  }

  async setScopes(kind: RecordKind, id: string, scopes: ReadonlySet<string>, authority: ReadonlySet<string> = scopes): Promise<void> {
    const key = { kind, id };
    const stored = await this.#stored(key);
    const added = scopes.difference(stored.scopes);
    const removed = stored.scopes.intersection(authority).difference(scopes);
    for (const scope of added) {
      stored.scopes.add(scope);
      this.#setEntry(scope, key, true);
    }
    for (const scope of removed) {
      stored.scopes.delete(scope);
      this.#setEntry(scope, key, false);
    }
  }

  async idsIn(scope: string, kind: RecordKind): Promise<string[]> {
    const sql = 'SELECT id FROM entries WHERE replica = ? AND scope = ? AND kind = ? AND active = 1';
    const ids = new Set((await readRows(this.queries, idRow, sql, this.#replicaId, scope, kind)).map(({ id }) => id));
    for (const change of this.#changedEntries.values()) {
      if (change.scope === scope && change.kind === kind) {
        if (change.isActive) {
          ids.add(change.id);
        } else {
          ids.delete(change.id);
        }
      }
    }
    return [...ids];
  }

  async replaceScope<Kind extends RecordKind>(scope: string, kind: Kind, records: RecordTypes[Kind][]): Promise<void> {
    const kept = new Set(records.map(({ id }) => id));
    const gone = (await this.idsIn(scope, kind)).filter((id) => !kept.has(id));
    await this.prefetch([...kept, ...gone].map((id) => ({ kind, id })));
    for (const record of records) {
      await this.setScopes(kind, record.id, new Set([scope]));
      await this.put(kind, record);
    }
    for (const id of gone) {
      await this.setScopes(kind, id, new Set(), new Set([scope]));
    }
  }

  async remove(kind: RecordKind, id: string): Promise<void> {
    await this.setScopes(kind, id, new Set(), await this.scopesOf(kind, id));
  }

  async grantsOf(userId: string): Promise<ReadonlySet<string>> {
    return this.newGrants.get(userId) ?? readGrants(this.queries, this.#replicaId, userId);
  }

  async setGrants(userId: string, scopes: ReadonlySet<string>): Promise<void> {
    const current = await this.grantsOf(userId);
    scopes.difference(current).forEach((scope) => this.#setGrant({ userId, scope, isActive: true }));
    current.difference(scopes).forEach((scope) => this.#setGrant({ userId, scope, isActive: false }));
    this.newGrants.set(userId, new Set(scopes));
  }

  async save(): Promise<void> {
    await this.#upsert(
      'records',
      ['kind', 'id'],
      ['revision', 'data'],
      [...this.#changedRecords.values()].map(({ kind, id, data }) => [kind, id, this.#revision, data]),
    );
    await this.#upsert(
      'entries',
      ['scope', 'kind', 'id'],
      ['revision', 'active'],
      [...this.#changedEntries.values()].map(({ scope, kind, id, isActive }) => [scope, kind, id, this.#revision, isActive ? 1 : 0]),
    );
    await this.#upsert(
      'grants',
      ['user_id', 'scope'],
      ['revision', 'active'],
      [...this.#changedGrants.values()].map(({ userId, scope, isActive }) => [userId, scope, this.#revision, isActive ? 1 : 0]),
    );
  }

  async #stored(key: RecordKey): Promise<StoredRecord> {
    const known = this.#known.get(keyOf(key));
    if (known) {
      return known;
    }
    await this.prefetch([key]);
    return this.#stored(key);
  }

  #setEntry(scope: string, { kind, id }: RecordKey, isActive: boolean): void {
    this.#changedEntries.set(`${scope}/${keyOf({ kind, id })}`, { scope, kind, id, isActive });
    this.touchedScopes.add(scope);
  }

  #setGrant(change: GrantChange): void {
    this.#changedGrants.set(`${change.userId}/${change.scope}`, change);
    this.touchedScopes.add(change.scope);
  }

  async #upsert(table: string, keys: string[], values: string[], rows: SqlValue[][]): Promise<void> {
    const columns = ['replica', ...keys, ...values];
    for (const batch of batchesOf(rows)) {
      await write(
        this.queries,
        `INSERT INTO ${table} (${columns.join(', ')}) VALUES ${batch.map(() => placeholders(columns.length)).join(', ')}
         ON CONFLICT (${['replica', ...keys].join(', ')}) DO UPDATE SET ${values.map((value) => `${value} = excluded.${value}`).join(', ')}`,
        ...batch.flatMap((row) => [this.#replicaId, ...row]),
      );
    }
  }
}
