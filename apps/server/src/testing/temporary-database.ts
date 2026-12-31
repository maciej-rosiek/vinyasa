import { randomUUID } from 'node:crypto';
import { MongoClient } from 'mongodb';
import { Client } from 'pg';

export interface TemporaryDatabase {
  url: string;
  drop(): Promise<void>;
}

export async function temporaryDatabase(serverUrl: string): Promise<TemporaryDatabase> {
  const name = `vinyasa_test_${randomUUID().replaceAll('-', '')}`;
  const url = new URL(serverUrl);
  url.pathname = `/${name}`;
  if (serverUrl.startsWith('mongodb')) {
    return { url: url.href, drop: () => dropMongo(url.href) };
  }
  await execute(serverUrl, `CREATE DATABASE ${name}`);
  return { url: url.href, drop: () => execute(serverUrl, `DROP DATABASE ${name} WITH (FORCE)`) };
}

async function dropMongo(url: string): Promise<void> {
  const client = new MongoClient(url);
  await client.db().dropDatabase();
  await client.close();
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
