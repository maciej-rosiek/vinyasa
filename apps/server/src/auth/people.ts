import type { Person } from '@vinyasa/core';
import { randomUUID } from 'node:crypto';
import { findOne, tables } from '../storage/index.ts';
import type { Database, Queries } from '../storage/index.ts';
import type { Identity } from './identity.ts';
import { SignInRefused } from './identity.ts';

export interface ProviderLink {
  userId: string;
  workspaceId: string;
}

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
      await queries.upsert(tables.identities, [{ method: identity.method, subject: identity.subject, person_id: personId }], []);
      return (await personWithIdentity(queries, identity)) ?? personId;
    });
  }

  async find(personId: string): Promise<Person | null> {
    const person = await findOne(this.#database, tables.people, { id: personId });
    return person ? { email: person.email, name: person.name } : null;
  }

  async connect(personId: string, providerId: string, link: ProviderLink): Promise<void> {
    await this.#database.upsert(
      tables.connections,
      [{ person_id: personId, provider: providerId, user_id: link.userId, workspace_id: link.workspaceId }],
      ['user_id', 'workspace_id'],
    );
  }

  async connection(personId: string, providerId: string): Promise<ProviderLink | null> {
    const link = await findOne(this.#database, tables.connections, { person_id: personId, provider: providerId });
    return link ? { userId: link.user_id, workspaceId: link.workspace_id } : null;
  }

  async isAdmin(personId: string): Promise<boolean> {
    const person = await findOne(this.#database, tables.people, { id: personId, email_verified: 1 });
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
  return (await findOne(queries, tables.identities, { method, subject }))?.person_id;
}

async function personWithEmail(queries: Queries, email: string, { emailVerified }: Identity): Promise<string | undefined> {
  return emailVerified ? (await findOne(queries, tables.people, { email, email_verified: 1 }))?.id : undefined;
}

async function createPerson(queries: Queries, email: string, { emailVerified, name }: Identity): Promise<string> {
  const personId = randomUUID();
  await queries.insert(tables.people, { id: personId, email, email_verified: emailVerified ? 1 : 0, name });
  return personId;
}
