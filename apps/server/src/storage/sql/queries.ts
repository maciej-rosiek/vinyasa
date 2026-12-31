import { z } from 'zod';
import { conditionsIn } from '../database.ts';
import type { Condition, Database, Filter, Queries } from '../database.ts';
import { tables } from '../tables.ts';
import type { Row, RowOf, Table, Value } from '../tables.ts';
import { CHANGES, changedRow } from './changes.ts';

const BATCH_SIZES = [100, 10, 1];
const LIST_GROWTH = 4;

const countRow = z.object({ count: z.number() });
const scopedIdRow = z.object({ id: z.string(), scope: z.string() });

type Entry = RowOf<typeof tables.entries>;

export interface Statements {
  rows(sql: string, parameters: readonly Value[]): Promise<unknown[]>;
  write(sql: string, parameters: readonly Value[]): Promise<number>;
}

interface Clause {
  sql: string;
  parameters: Value[];
}

export function sqlQueries({ rows, write }: Statements): Queries & Pick<Database, 'changesSince'> {
  return {
    async find(table, filter, { orderBy, descending = false, limit } = {}) {
      const where = whereClause(filter);
      const order = orderBy === undefined ? '' : ` ORDER BY ${orderBy}${descending ? ' DESC' : ''}`;
      const sql = `SELECT * FROM ${table.name}${where.sql}${order}${limit === undefined ? '' : ' LIMIT ?'}`;
      const found = await rows(sql, limit === undefined ? where.parameters : [...where.parameters, limit]);
      return found.map((row) => table.row.parse(row));
    },
    async count(table, filter) {
      const where = whereClause(filter);
      const [row] = await rows(`SELECT count(*) AS count FROM ${table.name}${where.sql}`, where.parameters);
      return countRow.parse(row).count;
    },
    async insert(table, row) {
      const { sql, parameters } = insertClause(table, [row]);
      await write(sql, parameters);
    },
    async upsert(table, rows, updatedColumns) {
      const updates = updatedColumns.map((column) => `${column} = excluded.${column}`).join(', ');
      const conflict = ` ON CONFLICT (${table.key.join(', ')}) DO ${updates === '' ? 'NOTHING' : `UPDATE SET ${updates}`}`;
      for (const batch of batchesOf(rows)) {
        const { sql, parameters } = insertClause(table, batch);
        await write(sql + conflict, parameters);
      }
    },
    async update(table, filter, values) {
      const where = whereClause(filter);
      const changes = Object.entries<Value | undefined>(values).map(([column, value]): [string, Value] => [column, value ?? null]);
      const assignments = changes.map(([column]) => `${column} = ?`).join(', ');
      return write(`UPDATE ${table.name} SET ${assignments}${where.sql}`, [...changes.map(([, value]) => value), ...where.parameters]);
    },
    async remove(table, filter) {
      const where = whereClause(filter);
      return write(`DELETE FROM ${table.name}${where.sql}`, where.parameters);
    },
    async take(table, filter) {
      const where = whereClause(filter);
      const [row] = await rows(`DELETE FROM ${table.name}${where.sql} RETURNING *`, where.parameters);
      return row === undefined ? undefined : table.row.parse(row);
    },
    async scopesOf(replicaId, kind, ids) {
      const where = whereClause<Entry>({ replica: replicaId, kind, id: { in: ids }, active: 1 });
      const found = await rows(`SELECT id, scope FROM entries${where.sql}`, where.parameters);
      return found.map((row) => scopedIdRow.parse(row));
    },
    async nextRevision(replicaId) {
      const [row] = await rows('UPDATE revisions SET value = value + 1 WHERE replica = ? RETURNING *', [replicaId]);
      return tables.revisions.row.parse(row).value;
    },
    async changesSince(replicaId, userId, cursor) {
      const [current] = await rows('SELECT * FROM revisions WHERE replica = ?', [replicaId]);
      const changed = await rows(CHANGES, [replicaId, userId, cursor, cursor, replicaId, userId, replicaId]);
      return {
        revision: current === undefined ? 0 : tables.revisions.row.parse(current).value,
        records: changed.map((row) => changedRow.parse(row)),
      };
    },
  };
}

function insertClause<R extends Row>({ name }: Table<R>, rows: readonly R[]): Clause {
  const columns = Object.keys(rows[0] ?? {});
  const placeholders = `(${columns.map(() => '?').join(', ')})`;
  return {
    sql: `INSERT INTO ${name} (${columns.join(', ')}) VALUES ${rows.map(() => placeholders).join(', ')}`,
    parameters: rows.flatMap((row) => columns.map((column) => row[column] ?? null)),
  };
}

function whereClause<R extends Row>(filter: Filter<R>): Clause {
  const clauses = conditionsIn(filter).map(([column, condition]) => conditionClause(column, condition));
  return {
    sql: clauses.length === 0 ? '' : ` WHERE ${clauses.map(({ sql }) => sql).join(' AND ')}`,
    parameters: clauses.flatMap(({ parameters }) => parameters),
  };
}

function conditionClause(column: string, condition: Condition): Clause {
  if (condition === null) {
    return { sql: `${column} IS NULL`, parameters: [] };
  }
  if (typeof condition !== 'object') {
    return { sql: `${column} = ?`, parameters: [condition] };
  }
  if ('in' in condition) {
    return listClause(`${column} IN`, condition.in, 'FALSE');
  }
  if ('notIn' in condition) {
    return listClause(`${column} NOT IN`, condition.notIn, 'TRUE');
  }
  if ('above' in condition) {
    return { sql: `${column} > ?`, parameters: [condition.above] };
  }
  if ('below' in condition) {
    return { sql: `${column} < ?`, parameters: [condition.below] };
  }
  return { sql: `${column} IS NOT NULL`, parameters: [] };
}

function listClause(comparison: string, values: readonly Value[], whenEmpty: string): Clause {
  const [first] = values;
  if (first === undefined) {
    return { sql: whenEmpty, parameters: [] };
  }
  const length = LIST_GROWTH ** Math.ceil(Math.log(values.length) / Math.log(LIST_GROWTH));
  const parameters = [...values, ...Array.from({ length: Math.max(0, length - values.length) }, () => first)];
  return { sql: `${comparison} (${parameters.map(() => '?').join(', ')})`, parameters };
}

function batchesOf<T>(items: readonly T[]): T[][] {
  const batches: T[][] = [];
  let start = 0;
  for (const size of BATCH_SIZES) {
    for (; items.length - start >= size; start += size) {
      batches.push(items.slice(start, start + size));
    }
  }
  return batches;
}
