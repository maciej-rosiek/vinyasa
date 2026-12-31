import type { CodeHostInfo, CodeUser } from '@vinyasa/core';
import type { CodeHost, CodeHostConnection } from '../code-hosts/port.ts';
import type { Credentials } from '../providers/port.ts';
import { findOne, tables } from '../storage/index.ts';
import type { Database, SecretBox } from '../storage/index.ts';

export interface CodeAccountOwner {
  providerId: string;
  userId: string;
}

interface CodeAccount {
  user: CodeUser;
  connection: CodeHostConnection;
}

export class CodeAccounts {
  readonly host: CodeHost;
  readonly #database: Database;
  readonly #secrets: SecretBox;
  readonly #known = new Map<string, Promise<CodeAccount | null>>();
  readonly #connected = new Map<string, CodeAccount>();

  constructor(host: CodeHost, database: Database, secrets: SecretBox) {
    this.host = host;
    this.#database = database;
    this.#secrets = secrets;
  }

  async infoFor(owner: CodeAccountOwner): Promise<CodeHostInfo> {
    await this.learn(owner);
    return { name: this.host.name, account: this.#connected.get(keyOf(owner))?.user ?? null };
  }

  connection(owner: CodeAccountOwner): CodeHostConnection | null {
    return this.#connected.get(keyOf(owner))?.connection ?? null;
  }

  async learn(owner: CodeAccountOwner): Promise<void> {
    const key = keyOf(owner);
    const known = this.#known.get(key) ?? this.#read(owner);
    this.#known.set(key, known);
    known.catch(() => this.#known.delete(key));
    await known;
  }

  async connect(owner: CodeAccountOwner, credentials: Credentials): Promise<void> {
    let latest = credentials;
    let isStored = false;
    const connection = this.host.connect(credentials, async (refreshed) => {
      latest = refreshed;
      if (isStored) {
        await this.#saveCredentials(owner, refreshed);
      }
    });
    const user = await connection.user();
    const row = { ...this.#idOf(owner), profile: JSON.stringify(user), credentials: this.#secrets.seal(JSON.stringify(latest)) };
    await this.#database.upsert(tables.codeAccounts, [row], ['profile', 'credentials']);
    isStored = true;
    this.#remember(owner, { user, connection });
  }

  async disconnect(owner: CodeAccountOwner): Promise<void> {
    await this.#database.remove(tables.codeAccounts, this.#idOf(owner));
    this.#connected.delete(keyOf(owner));
    this.#known.set(keyOf(owner), Promise.resolve(null));
  }

  async #read(owner: CodeAccountOwner): Promise<CodeAccount | null> {
    const row = await findOne(this.#database, tables.codeAccounts, this.#idOf(owner));
    if (!row) {
      return null;
    }
    const connection = this.host.connect(JSON.parse(this.#secrets.open(row.credentials)), (refreshed) =>
      this.#saveCredentials(owner, refreshed),
    );
    const account: CodeAccount = { user: JSON.parse(row.profile), connection };
    this.#connected.set(keyOf(owner), account);
    return account;
  }

  #remember(owner: CodeAccountOwner, account: CodeAccount): void {
    this.#connected.set(keyOf(owner), account);
    this.#known.set(keyOf(owner), Promise.resolve(account));
  }

  async #saveCredentials(owner: CodeAccountOwner, credentials: Credentials): Promise<void> {
    await this.#database.update(tables.codeAccounts, this.#idOf(owner), { credentials: this.#secrets.seal(JSON.stringify(credentials)) });
  }

  #idOf({ providerId, userId }: CodeAccountOwner): { host: string; provider: string; user_id: string } {
    return { host: this.host.id, provider: providerId, user_id: userId };
  }
}

function keyOf({ providerId, userId }: CodeAccountOwner): string {
  return `${providerId}:${userId}`;
}
