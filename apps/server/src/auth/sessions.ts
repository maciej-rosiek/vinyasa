import { z } from 'zod';
import { readRow, write } from '../storage/index.ts';
import type { Database } from '../storage/index.ts';
import { hashOfToken, newToken } from './tokens.ts';

const DAY_MS = 86_400_000;

const sessionRow = z
  .object({ person_id: z.string(), provider: z.string().nullable() })
  .transform(({ person_id, provider }) => ({ personId: person_id, providerId: provider }));

export type Session = z.output<typeof sessionRow>;

export class Sessions {
  readonly days: number;
  readonly #database: Database;

  constructor(database: Database, days: number) {
    this.#database = database;
    this.days = days;
  }

  async start(personId: string, providerId: string | null): Promise<string> {
    const token = newToken();
    await write(this.#database, 'DELETE FROM sessions WHERE expires_at < ?', Date.now());
    await write(
      this.#database,
      'INSERT INTO sessions (token_hash, person_id, provider, expires_at) VALUES (?, ?, ?, ?)',
      hashOfToken(token),
      personId,
      providerId,
      Date.now() + this.days * DAY_MS,
    );
    return token;
  }

  async find(token: string | undefined): Promise<Session | null> {
    if (token === undefined) {
      return null;
    }
    const sql = `SELECT person_id, provider FROM sessions WHERE token_hash = ? AND expires_at > ?
      AND NOT EXISTS (SELECT 1 FROM sign_ins WHERE sign_ins.person_id = sessions.person_id AND sign_ins.active = 0)`;
    return (await readRow(this.#database, sessionRow, sql, hashOfToken(token), Date.now())) ?? null;
  }

  async useProvider(token: string, providerId: string): Promise<void> {
    await write(this.#database, 'UPDATE sessions SET provider = ? WHERE token_hash = ?', providerId, hashOfToken(token));
  }

  async endAllOf(personId: string): Promise<void> {
    await write(this.#database, 'DELETE FROM sessions WHERE person_id = ?', personId);
  }

  async end(token: string): Promise<void> {
    await write(this.#database, 'DELETE FROM sessions WHERE token_hash = ?', hashOfToken(token));
  }
}
