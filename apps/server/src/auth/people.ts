import type { Person } from '@vinyasa/core';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { readRow, write } from '../storage/index.ts';
import type { Database, Queries } from '../storage/index.ts';
import type { Identity } from './identity.ts';
import { SignInRefused } from './identity.ts';

const idRow = z.object({ id: z.string() });
const personRow = z.object({ email: z.string(), name: z.string() });
const connectionRow = z
  .object({ user_id: z.string(), workspace_id: z.string() })
  .transform(({ user_id, workspace_id }) => ({ userId: user_id, workspaceId: workspace_id }));

export type ProviderLink = z.output<typeof connectionRow>;

export class People {
  readonly #database: Database;
  readonly #allowed: string[];
  readonly #admins: string[];

  constructor(database: Database, allowed: string[], admins: string[]) {
    this.#database = database;
    this.#allowed = allowed;
    this.#admins = admins;
  }

  async signIn(identity: Identity): Promise<string> {
    const email = identity.email.toLowerCase();
    if (!this.isAllowed(email, identity.emailVerified)) {
      throw new SignInRefused(`${identity.email} may not sign in here`);
    }
    return this.#database.transaction(async (queries) => {
      const known = await personWithIdentity(queries, identity);
      if (known !== undefined) {
        return known;
      }
      const personId = (await personWithEmail(queries, email, identity)) ?? (await createPerson(queries, email, identity));
      const sql = 'INSERT INTO identities (method, subject, person_id) VALUES (?, ?, ?) ON CONFLICT (method, subject) DO NOTHING';
      await write(queries, sql, identity.method, identity.subject, personId);
      return (await personWithIdentity(queries, identity)) ?? personId;
    });
  }

  async find(personId: string): Promise<Person | null> {
    return (await readRow(this.#database, personRow, 'SELECT email, name FROM people WHERE id = ?', personId)) ?? null;
  }

  async connect(personId: string, providerId: string, link: ProviderLink): Promise<void> {
    await write(
      this.#database,
      `INSERT INTO connections (person_id, provider, user_id, workspace_id) VALUES (?, ?, ?, ?)
       ON CONFLICT (person_id, provider) DO UPDATE SET user_id = excluded.user_id, workspace_id = excluded.workspace_id`,
      personId,
      providerId,
      link.userId,
      link.workspaceId,
    );
  }

  async connection(personId: string, providerId: string): Promise<ProviderLink | null> {
    const sql = 'SELECT user_id, workspace_id FROM connections WHERE person_id = ? AND provider = ?';
    return (await readRow(this.#database, connectionRow, sql, personId, providerId)) ?? null;
  }

  async isAdmin(personId: string): Promise<boolean> {
    const sql = 'SELECT email, name FROM people WHERE id = ? AND email_verified = 1';
    const person = await readRow(this.#database, personRow, sql, personId);
    return person !== undefined && this.#admins.includes(person.email);
  }

  isAllowed(email: string, verified: boolean): boolean {
    if (this.#allowed.includes('*')) {
      return true;
    }
    return verified && this.#allowed.some((entry) => (entry.startsWith('@') ? email.endsWith(entry) : email === entry));
  }
}

async function personWithIdentity(queries: Queries, { method, subject }: Identity): Promise<string | undefined> {
  const sql = 'SELECT person_id AS id FROM identities WHERE method = ? AND subject = ?';
  return (await readRow(queries, idRow, sql, method, subject))?.id;
}

async function personWithEmail(queries: Queries, email: string, { emailVerified }: Identity): Promise<string | undefined> {
  const sql = 'SELECT id FROM people WHERE email = ? AND email_verified = 1';
  return emailVerified ? (await readRow(queries, idRow, sql, email))?.id : undefined;
}

async function createPerson(queries: Queries, email: string, { emailVerified, name }: Identity): Promise<string> {
  const personId = randomUUID();
  const sql = 'INSERT INTO people (id, email, email_verified, name) VALUES (?, ?, ?, ?)';
  await write(queries, sql, personId, email, emailVerified ? 1 : 0, name);
  return personId;
}
