import type { RecordKind, RecordTypes } from '@vinyasa/core';
import { z } from 'zod';
import { batchesOf, placeholders, readRows } from '../storage/index.ts';
import type { Queries } from '../storage/index.ts';

const recordRow = z.object({ id: z.string(), revision: z.number(), data: z.string() });
const entryRow = z.object({ id: z.string(), scope: z.string() });
const scopeRow = z.object({ scope: z.string() });

export interface RecordKey {
  kind: RecordKind;
  id: string;
}

export interface StoredRecord {
  data: string | null;
  revision: number;
  scopes: Set<string>;
}

export function keyOf({ kind, id }: RecordKey): string {
  return `${kind}/${id}`;
}

export function parseRecord<Kind extends RecordKind>(data: string): RecordTypes[Kind] {
  return JSON.parse(data);
}

export async function readStored(queries: Queries, replicaId: string, keys: readonly RecordKey[]): Promise<Map<string, StoredRecord>> {
  const stored = new Map(keys.map((key): [string, StoredRecord] => [keyOf(key), { data: null, revision: 0, scopes: new Set() }]));
  const idsByKind = Map.groupBy(new Map(keys.map((key) => [keyOf(key), key])).values(), ({ kind }) => kind);
  for (const [kind, wanted] of idsByKind) {
    for (const batch of batchesOf(wanted.map(({ id }) => id))) {
      const condition = `replica = ? AND kind = ? AND id IN ${placeholders(batch.length)}`;
      const records = await readRows(
        queries,
        recordRow,
        `SELECT id, revision, data FROM records WHERE ${condition}`,
        replicaId,
        kind,
        ...batch,
      );
      for (const { id, revision, data } of records) {
        const record = stored.get(keyOf({ kind, id }));
        if (record) {
          record.revision = revision;
          record.data = data;
        }
      }
      const entries = await readRows(
        queries,
        entryRow,
        `SELECT id, scope FROM entries WHERE ${condition} AND active = 1`,
        replicaId,
        kind,
        ...batch,
      );
      entries.forEach(({ id, scope }) => stored.get(keyOf({ kind, id }))?.scopes.add(scope));
    }
  }
  return stored;
}

export async function readGrants(queries: Queries, replicaId: string, userId: string): Promise<Set<string>> {
  const sql = 'SELECT scope FROM grants WHERE replica = ? AND user_id = ? AND active = 1';
  return new Set((await readRows(queries, scopeRow, sql, replicaId, userId)).map(({ scope }) => scope));
}
