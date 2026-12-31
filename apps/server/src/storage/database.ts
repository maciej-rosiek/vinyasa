import type { RecordKind } from '@vinyasa/core';
import type { Row, Table, Value } from './tables.ts';

export type Condition<V extends Value = Value> =
  | V
  | { in: readonly V[] }
  | { notIn: readonly V[] }
  | { above: number }
  | { below: number }
  | { not: null };

export type Filter<R extends Row> = { [Column in keyof R]?: Condition<R[Column]> };

export interface FindOptions<R extends Row> {
  orderBy?: keyof R & string;
  descending?: boolean;
  limit?: number;
}

export interface ScopedId {
  id: string;
  scope: string;
}

export interface Queries {
  find<R extends Row>(table: Table<R>, filter: Filter<R>, options?: FindOptions<R>): Promise<R[]>;
  count<R extends Row>(table: Table<R>, filter: Filter<R>): Promise<number>;
  insert<R extends Row>(table: Table<R>, row: R): Promise<void>;
  upsert<R extends Row>(table: Table<R>, rows: readonly R[], updatedColumns: readonly (keyof R & string)[]): Promise<void>;
  update<R extends Row>(table: Table<R>, filter: Filter<R>, values: Partial<R>): Promise<number>;
  remove<R extends Row>(table: Table<R>, filter: Filter<R>): Promise<number>;
  take<R extends Row>(table: Table<R>, filter: Filter<R>): Promise<R | undefined>;
  scopesOf(replicaId: string, kind: RecordKind, ids: readonly string[]): Promise<ScopedId[]>;
  nextRevision(replicaId: string): Promise<number>;
}

export interface ChangedRecord {
  kind: RecordKind;
  id: string;
  revision: number;
  data: string | null;
}

export interface Changes {
  revision: number;
  records: ChangedRecord[];
}

export interface Database extends Queries {
  changesSince(replicaId: string, userId: string, cursor: number): Promise<Changes>;
  transaction<T>(work: (queries: Queries) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export interface DatabaseKind {
  schemes: string[];
  open(url: string): Promise<Database>;
}

export async function findOne<R extends Row>(queries: Queries, table: Table<R>, filter: Filter<R>): Promise<R | undefined> {
  const [row] = await queries.find(table, filter, { limit: 1 });
  return row;
}

export function conditionsIn<R extends Row>(filter: Filter<R>): [string, Condition][] {
  const conditions: [string, Condition | undefined][] = Object.entries(filter);
  return conditions.map(([column, condition]) => {
    if (condition === undefined) {
      throw new Error(`the filter for ${column} has no value`);
    }
    return [column, condition];
  });
}
