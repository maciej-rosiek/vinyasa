import { Pool, types } from 'pg';
import type { ClientBase } from 'pg';
import type { DatabaseKind } from '../database.ts';
import { sqlQueries } from '../sql/queries.ts';
import type { Statements } from '../sql/queries.ts';
import { schema } from '../sql/schema.ts';

const SCHEMA_LOCK = 4_800;

types.setTypeParser(types.builtins.INT8, Number);

export const postgres: DatabaseKind = {
  schemes: ['postgres', 'postgresql'],
  async open(url) {
    const pool = new Pool({ connectionString: url, keepAlive: true });
    pool.on('error', (error) => console.warn(`a database connection was lost: ${error.message}`));

    async function inTransaction<T>(work: (statements: Statements) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      let lost: Error | undefined;
      try {
        await client.query('BEGIN');
        const result = await work(statementsOf(client));
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK').catch((failure: Error) => {
          lost = failure;
        });
        throw error;
      } finally {
        client.release(lost);
      }
    }

    await inTransaction(async (statements) => {
      await statements.rows('SELECT pg_advisory_xact_lock(?)', [SCHEMA_LOCK]);
      await statements.write(schema({ tableOptions: '' }), []);
    });
    return {
      ...sqlQueries(statementsOf(pool)),
      transaction: (work) => inTransaction((statements) => work(sqlQueries(statements))),
      close: () => pool.end(),
    };
  },
};

function statementsOf(client: Pool | ClientBase): Statements {
  const run = (sql: string, parameters: readonly unknown[]) =>
    parameters.length === 0 ? client.query(sql) : client.query(numbered(sql), [...parameters]);
  return {
    rows: async (sql, parameters) => (await run(sql, parameters)).rows,
    write: async (sql, parameters) => (await run(sql, parameters)).rowCount ?? 0,
  };
}

function numbered(sql: string): string {
  let count = 0;
  return sql.replaceAll('?', () => {
    count += 1;
    return `$${count}`;
  });
}
