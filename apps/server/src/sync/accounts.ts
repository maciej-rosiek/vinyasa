import type { User } from '@vinyasa/core';
import type { Account, AccountWorkspace, Credentials, Provider, ProviderConnection } from '../providers/port.ts';
import { findOne, tables } from '../storage/index.ts';
import type { Database, RowOf, SecretBox } from '../storage/index.ts';

export function replicaIdOf(providerId: string, workspaceId: string): string {
  return `${providerId}:${workspaceId}`;
}

export interface AccountProfile {
  user: User;
  workspaces: AccountWorkspace[];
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
    await this.#database.upsert(
      tables.accounts,
      [
        {
          provider: providerId,
          user_id: userId,
          profile: JSON.stringify(account),
          credentials: this.#secrets.seal(JSON.stringify(latest)),
          active: 1,
        },
      ],
      ['profile', 'credentials', 'active'],
    );
    this.#connections.set(keyOf(providerId, userId), Promise.resolve(connection));
    return account;
  }

  async profile(providerId: string, userId: string): Promise<AccountProfile | null> {
    const row = await this.#row(providerId, userId);
    if (row && this.provider(providerId).isBuiltIn) {
      return (await this.connection(providerId, userId)).account();
    }
    return row ? JSON.parse(row.profile) : null;
  }

  async isActive(providerId: string, userId: string): Promise<boolean> {
    return (await this.#row(providerId, userId))?.active === 1;
  }

  async deactivate(providerId: string, userId: string): Promise<void> {
    this.#connections.delete(keyOf(providerId, userId));
    await this.#database.update(tables.accounts, { provider: providerId, user_id: userId }, { active: 0 });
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
    await this.#database.upsert(tables.projectSettings, [{ replica: replicaId, project_id: projectId, key, value }], ['value']);
  }

  async #settingsOf(providerId: string, projectId: string): Promise<Record<string, string>> {
    const settings = await this.#database.find(tables.projectSettings, { project_id: projectId });
    const ofProvider = settings.filter(({ replica }) => replica.startsWith(replicaIdOf(providerId, '')));
    return Object.fromEntries(ofProvider.map(({ key, value }) => [key, value]));
  }

  async #saveCredentials(providerId: string, userId: string, credentials: Credentials): Promise<void> {
    const sealed = this.#secrets.seal(JSON.stringify(credentials));
    await this.#database.update(tables.accounts, { provider: providerId, user_id: userId }, { credentials: sealed });
  }

  #row(providerId: string, userId: string): Promise<RowOf<typeof tables.accounts> | undefined> {
    return findOne(this.#database, tables.accounts, { provider: providerId, user_id: userId });
  }
}

function keyOf(providerId: string, userId: string): string {
  return `${providerId}:${userId}`;
}
