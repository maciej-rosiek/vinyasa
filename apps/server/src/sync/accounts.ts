import type { User, Workspace } from '@vinyasa/core';
import { z } from 'zod';
import type { Account, Credentials, Provider, ProviderConnection } from '../providers/port.ts';
import { readRow, readRows, write } from '../storage/index.ts';
import type { Database, SecretBox } from '../storage/index.ts';

const accountRow = z.object({ profile: z.string(), credentials: z.string(), active: z.number() });
const settingRow = z.object({ key: z.string(), value: z.string() });
const presenceRow = z.object({ active: z.number() });

export function replicaIdOf(providerId: string, workspaceId: string): string {
  return `${providerId}:${workspaceId}`;
}

export interface AccountProfile {
  user: User;
  workspaces: Workspace[];
}

export class Accounts {
  readonly #database: Database;
  readonly #secrets: SecretBox;
  readonly #providers: ReadonlyMap<string, Provider>;
  readonly #connections = new Map<string, Promise<ProviderConnection>>();

  constructor(database: Database, secrets: SecretBox, providers: ReadonlyMap<string, Provider>) {
    this.#database = database;
    this.#secrets = secrets;
    this.#providers = providers;
  }

  find(providerId: string): Provider | undefined {
    return this.#providers.get(providerId);
  }

  provider(providerId: string): Provider {
    const provider = this.#providers.get(providerId);
    if (!provider) {
      throw new Error(`the provider ${providerId} is not configured`);
    }
    return provider;
  }

  providers(): Provider[] {
    return [...this.#providers.values()];
  }

  async signIn(providerId: string, credentials: Credentials): Promise<Account> {
    let latest = credentials;
    let userId: string | null = null;
    const connection = this.provider(providerId).connect(credentials, {
      settingsOf: (projectId) => this.#settingsOf(providerId, projectId),
      saveCredentials: async (refreshed) => {
        latest = refreshed;
        if (userId !== null) {
          await this.#saveCredentials(providerId, userId, refreshed);
        }
      },
    });
    const account = await connection.account();
    userId = account.user.id;
    await write(
      this.#database,
      `INSERT INTO accounts (provider, user_id, profile, credentials, active) VALUES (?, ?, ?, ?, 1)
       ON CONFLICT (provider, user_id) DO UPDATE SET profile = excluded.profile, credentials = excluded.credentials, active = 1`,
      providerId,
      userId,
      JSON.stringify(account),
      this.#secrets.seal(JSON.stringify(latest)),
    );
    this.#connections.set(keyOf(providerId, userId), Promise.resolve(connection));
    return account;
  }

  async profile(providerId: string, userId: string): Promise<AccountProfile | null> {
    const row = await this.#row(providerId, userId);
    return row ? JSON.parse(row.profile) : null;
  }

  async isActive(providerId: string, userId: string): Promise<boolean> {
    const sql = 'SELECT active FROM accounts WHERE provider = ? AND user_id = ?';
    return (await readRow(this.#database, presenceRow, sql, providerId, userId))?.active === 1;
  }

  async deactivate(providerId: string, userId: string): Promise<void> {
    this.#connections.delete(keyOf(providerId, userId));
    await write(this.#database, 'UPDATE accounts SET active = 0 WHERE provider = ? AND user_id = ?', providerId, userId);
  }

  connection(providerId: string, userId: string): Promise<ProviderConnection> {
    const key = keyOf(providerId, userId);
    const existing = this.#connections.get(key);
    if (existing) {
      return existing;
    }
    const connection = this.#connect(providerId, userId);
    this.#connections.set(key, connection);
    connection.catch(() => this.#connections.delete(key));
    return connection;
  }

  async #connect(providerId: string, userId: string): Promise<ProviderConnection> {
    const row = await this.#row(providerId, userId);
    if (!row) {
      throw new Error(`the account ${userId} is not signed in`);
    }
    return this.provider(providerId).connect(JSON.parse(this.#secrets.open(row.credentials)), {
      settingsOf: (projectId) => this.#settingsOf(providerId, projectId),
      saveCredentials: (credentials) => this.#saveCredentials(providerId, userId, credentials),
    });
  }

  async saveSetting(replicaId: string, projectId: string, key: string, value: string): Promise<void> {
    await write(
      this.#database,
      `INSERT INTO project_settings (replica, project_id, key, value) VALUES (?, ?, ?, ?)
       ON CONFLICT (replica, project_id, key) DO UPDATE SET value = excluded.value`,
      replicaId,
      projectId,
      key,
      value,
    );
  }

  async #settingsOf(providerId: string, projectId: string): Promise<Record<string, string>> {
    const sql = 'SELECT key, value FROM project_settings WHERE replica LIKE ? AND project_id = ?';
    const settings = await readRows(this.#database, settingRow, sql, replicaIdOf(providerId, '%'), projectId);
    return Object.fromEntries(settings.map(({ key, value }) => [key, value]));
  }

  async #saveCredentials(providerId: string, userId: string, credentials: Credentials): Promise<void> {
    await write(
      this.#database,
      'UPDATE accounts SET credentials = ? WHERE provider = ? AND user_id = ?',
      this.#secrets.seal(JSON.stringify(credentials)),
      providerId,
      userId,
    );
  }

  #row(providerId: string, userId: string): Promise<z.infer<typeof accountRow> | undefined> {
    const sql = 'SELECT profile, credentials, active FROM accounts WHERE provider = ? AND user_id = ?';
    return readRow(this.#database, accountRow, sql, providerId, userId);
  }
}

function keyOf(providerId: string, userId: string): string {
  return `${providerId}:${userId}`;
}
