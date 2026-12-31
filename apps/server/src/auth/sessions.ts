import { findOne, tables } from '../storage/index.ts';
import type { Database } from '../storage/index.ts';
import { hashOfToken, newToken } from './tokens.ts';

const DAY_MS = 86_400_000;

export interface Session {
  personId: string;
  providerId: string | null;
}

export class Sessions {
  readonly days: number;
  readonly #database: Database;

  constructor(database: Database, days: number) {
    this.#database = database;
    this.days = days;
  }

  async start(personId: string, providerId: string | null): Promise<string> {
    const token = newToken();
    await this.#database.remove(tables.sessions, { expires_at: { below: Date.now() } });
    await this.#database.insert(tables.sessions, {
      token_hash: hashOfToken(token),
      person_id: personId,
      provider: providerId,
      expires_at: Date.now() + this.days * DAY_MS,
    });
    return token;
  }

  async find(token: string | undefined): Promise<Session | null> {
    if (token === undefined) {
      return null;
    }
    const session = await findOne(this.#database, tables.sessions, { token_hash: hashOfToken(token), expires_at: { above: Date.now() } });
    if (!session || (await findOne(this.#database, tables.signIns, { person_id: session.person_id, active: 0 }))) {
      return null;
    }
    return { personId: session.person_id, providerId: session.provider };
  }

  async useProvider(token: string, providerId: string): Promise<void> {
    await this.#database.update(tables.sessions, { token_hash: hashOfToken(token) }, { provider: providerId });
  }

  async endAllOf(personId: string): Promise<void> {
    await this.#database.remove(tables.sessions, { person_id: personId });
  }

  async end(token: string): Promise<void> {
    await this.#database.remove(tables.sessions, { token_hash: hashOfToken(token) });
  }
}
