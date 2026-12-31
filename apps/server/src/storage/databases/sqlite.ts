import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { StatementSync } from 'node:sqlite';
import type { DatabaseKind } from '../database.ts';
import { serialQueue } from '../serial-queue.ts';
import { sqlQueries } from '../sql/queries.ts';
import type { Statements } from '../sql/queries.ts';
import { schema } from '../sql/schema.ts';

export const sqlite: DatabaseKind = {
  schemes: ['sqlite'],
  async open(url) {
    const path = url.slice('sqlite:'.length);
    mkdirSync(dirname(path), { recursive: true });
    const connection = new DatabaseSync(path);
    connection.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA temp_store = MEMORY;');
    connection.exec(schema({ tableOptions: ' WITHOUT ROWID' }));
    const statements = statementsOf(connection);
    const oneAtATime = serialQueue();
    return {
      ...sqlQueries({
        rows: (sql, parameters) => oneAtATime(() => statements.rows(sql, parameters)),
        write: (sql, parameters) => oneAtATime(() => statements.write(sql, parameters)),
      }),
      transaction: (work) =>
        oneAtATime(async () => {
          connection.exec('BEGIN IMMEDIATE');
          try {
            const result = await work(sqlQueries(statements));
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

function statementsOf(connection: DatabaseSync): Statements {
  const prepared = new Map<string, StatementSync>();
  const prepare = (sql: string) => {
    const statement = prepared.get(sql) ?? connection.prepare(sql);
    prepared.set(sql, statement);
    return statement;
  };
  return {
    rows: async (sql, parameters) => prepare(sql).all(...parameters),
    write: async (sql, parameters) => Number(prepare(sql).run(...parameters).changes),
  };
}
