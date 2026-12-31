import type { Database, DatabaseKind } from '../database.ts';
import { mongo } from './mongo.ts';
import { postgres } from './postgres.ts';
import { sqlite } from './sqlite.ts';

const KINDS: DatabaseKind[] = [sqlite, postgres, mongo];

export async function openDatabase(url: string): Promise<Database> {
  const [scheme = ''] = url.split(':');
  const kind = KINDS.find(({ schemes }) => schemes.includes(scheme));
  if (!kind) {
    const known = KINDS.flatMap(({ schemes }) => schemes.map((name) => `${name}:`));
    throw new Error(`DATABASE_URL must start with one of ${known.join(', ')}`);
  }
  return kind.open(url);
}
