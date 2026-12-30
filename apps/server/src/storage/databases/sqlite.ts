import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { StatementSync } from 'node:sqlite';
import type { DatabaseKind, Queries } from '../database.ts';
import { schema } from '../schema.ts';

export const sqlite: DatabaseKind = {
  schemes: ['sqlite'],
  async open(url) {
    const path = url.slice('sqlite:'.length);
    mkdirSync(dirname(path), { recursive: true });
    const connection = new DatabaseSync(path);
    connection.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA temp_store = MEMORY;');
    connection.exec(schema({ tableOptions: ' WITHOUT ROWID' }));
    const queries = queriesOf(connection);
    const oneAtATime = serialQueue();
    return {
      rows: (sql, parameters) => oneAtATime(() => queries.rows(sql, parameters)),
      write: (sql, parameters) => oneAtATime(() => queries.write(sql, parameters)),
      transaction: (work) =>
        oneAtATime(async () => {
          connection.exec('BEGIN IMMEDIATE');
          try {
            const result = await work(queries);
            connection.exec('COMMIT');
            return result;
          } catch (error) {
            connection.exec('ROLLBACK');
            throw error;
          }
        }),
      close: () => oneAtATime(async () => connection.close()),
    };
  },
};

function queriesOf(connection: DatabaseSync): Queries {
  const statements = new Map<string, StatementSync>();
  const prepare = (sql: string) => {
    const statement = statements.get(sql) ?? connection.prepare(sql);
    statements.set(sql, statement);
    return statement;
  };
  return {
    rows: async (sql, parameters) => prepare(sql).all(...parameters),
    write: async (sql, parameters) => Number(prepare(sql).run(...parameters).changes),
  };
}

function serialQueue(): <T>(work: () => Promise<T>) => Promise<T> {
  let last: Promise<unknown> = Promise.resolve();
  return (work) => {
    const result = last.then(work);
    last = result.catch(() => undefined);
    return result;
  };
}
