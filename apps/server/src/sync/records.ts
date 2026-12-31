import type { RecordKind, RecordTypes } from '@vinyasa/core';
import { tables } from '../storage/index.ts';
import type { Queries } from '../storage/index.ts';

const IDS_PER_READ = 1_000;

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
    for (let start = 0; start < wanted.length; start += IDS_PER_READ) {
      const ids = wanted.slice(start, start + IDS_PER_READ).map(({ id }) => id);
      for (const { id, revision, data } of await queries.find(tables.records, { replica: replicaId, kind, id: { in: ids } })) {
        const record = stored.get(keyOf({ kind, id }));
        if (record) {
          record.revision = revision;
          record.data = data;
        }
      }
      const scopedIds = await queries.scopesOf(replicaId, kind, ids);
      scopedIds.forEach(({ id, scope }) => stored.get(keyOf({ kind, id }))?.scopes.add(scope));
    }
  }
  return stored;
}

export async function readGrants(queries: Queries, replicaId: string, userId: string): Promise<Set<string>> {
  const grants = await queries.find(tables.grants, { replica: replicaId, user_id: userId, active: 1 });
  return new Set(grants.map(({ scope }) => scope));
}
