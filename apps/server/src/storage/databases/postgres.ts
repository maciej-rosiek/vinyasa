import { Pool, types } from 'pg';
import type { ClientBase } from 'pg';
import type { DatabaseKind, Queries } from '../database.ts';
import { schema } from '../schema.ts';

const SCHEMA_LOCK = 4_800;

types.setTypeParser(types.builtins.INT8, Number);

export const postgres: DatabaseKind = {
  schemes: ['postgres', 'postgresql'],
  async open(url) {
    const pool = new Pool({ connectionString: url, keepAlive: true });
    pool.on('error', (error) => console.warn(`a database connection was lost: ${error.message}`));

    async function transaction<T>(work: (queries: Queries) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      let lost: Error | undefined;
      try {
        await client.query('BEGIN');
        const result = await work(queriesOf(client));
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

    await transaction(async (queries) => {
      await queries.rows('SELECT pg_advisory_xact_lock(?)', [SCHEMA_LOCK]);
      await queries.write(schema({ tableOptions: '' }), []);
    });
    return { ...queriesOf(pool), transaction, close: () => pool.end() };
  },
};

function queriesOf(client: Pool | ClientBase): Queries {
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
