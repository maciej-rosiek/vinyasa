import { randomUUID } from 'node:crypto';
import { Client } from 'pg';

export interface TemporaryPostgres {
  url: string;
  drop(): Promise<void>;
}

export async function temporaryPostgres(serverUrl: string): Promise<TemporaryPostgres> {
  const name = `vinyasa_test_${randomUUID().replaceAll('-', '')}`;
  await execute(serverUrl, `CREATE DATABASE ${name}`);
  const url = new URL(serverUrl);
  url.pathname = `/${name}`;
  return { url: url.href, drop: () => execute(serverUrl, `DROP DATABASE ${name} WITH (FORCE)`) };
}

async function execute(url: string, sql: string): Promise<void> {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}
