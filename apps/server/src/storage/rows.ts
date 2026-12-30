import type { z } from 'zod';
import type { Queries, SqlValue } from './database.ts';

const BATCH_SIZES = [100, 10, 1];

export async function readRows<T extends z.ZodType>(
  queries: Queries,
  schema: T,
  sql: string,
  ...parameters: SqlValue[]
): Promise<z.output<T>[]> {
  const rows = await queries.rows(sql, parameters);
  return rows.map((row) => schema.parse(row));
}

export async function readRow<T extends z.ZodType>(
  queries: Queries,
  schema: T,
  sql: string,
  ...parameters: SqlValue[]
): Promise<z.output<T> | undefined> {
  const [row] = await readRows(queries, schema, sql, ...parameters);
  return row;
}

export function write(queries: Queries, sql: string, ...parameters: SqlValue[]): Promise<number> {
  return queries.write(sql, parameters);
}

export function batchesOf<T>(items: readonly T[]): T[][] {
  const batches: T[][] = [];
  let start = 0;
  for (const size of BATCH_SIZES) {
    for (; items.length - start >= size; start += size) {
      batches.push(items.slice(start, start + size));
    }
  }
  return batches;
}

export function placeholders(count: number): string {
  return `(${Array.from({ length: count }, () => '?').join(', ')})`;
}
