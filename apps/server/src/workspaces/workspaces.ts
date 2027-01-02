import type { OpenWorkspace, ProviderInfo, WorkspaceOverview, WorkspaceReference } from '@vinyasa/core';
import type { People, WorkspaceLink } from '../auth/index.ts';
import type { Config } from '../config/index.ts';
import type { Account, AccountWorkspace, Provider } from '../providers/port.ts';
import { replicaIdOf } from '../sync/index.ts';
import type { Accounts, Member, Reader, SyncEngine } from '../sync/index.ts';

export interface WorkspacesOptions {
  config: Config;
  people: People;
  accounts: Accounts;
  engine: SyncEngine;
}

export class Workspaces {
  readonly #options: WorkspacesOptions;

  constructor(options: WorkspacesOptions) {
    this.#options = options;
  }

  connectable(): Provider[] {
    return this.#options.accounts.providers().filter(({ isBuiltIn, oauth, token }) => !isBuiltIn && (oauth !== null || token !== null));
  }

  mayUse(provider: Provider, account: Account): boolean {
    return this.#allowed(provider, account.workspaces).length > 0;
  }

  async connect(personId: string, provider: Provider, { user, workspaces }: Account): Promise<void> {
    const { people } = this.#options;
    const allowed = this.#allowed(provider, workspaces);
    const open = (await people.openWorkspaces(personId)).filter(({ providerId }) => providerId === provider.id);
    const known = allowed.filter(({ id }) => open.some(({ workspaceId }) => workspaceId === id));
    for (const { id } of known.length > 0 ? known : allowed.slice(0, 1)) {
      await people.open(personId, { providerId: provider.id, workspaceId: id, userId: user.id });
    }
  }

  async openOf(personId: string): Promise<OpenWorkspace[]> {
    const { accounts, people } = this.#options;
    const open: OpenWorkspace[] = [];
    for (const { providerId, workspaceId, userId } of await people.openWorkspaces(personId)) {
      const provider = accounts.find(providerId);
      const workspace = provider && (await this.#workspacesOf(provider, userId)).find(({ id }) => id === workspaceId);
      if (workspace) {
        const isConnected = await accounts.isActive(providerId, userId);
        open.push({ ...referenceTo(provider, workspace), userId, isConnected, role: workspace.role ?? null });
      }
    }
    return open;
  }

  async overviewOf(personId: string): Promise<WorkspaceOverview> {
    return {
      closed: (await this.#closedOf(personId)).map(({ provider, workspace }) => referenceTo(provider, workspace)),
      providers: this.connectable().map(providerInfoOf),
      mayCreate: this.#options.config.ownWorkspaces,
    };
  }

  async open(personId: string, key: string): Promise<boolean> {
    const closed = (await this.#closedOf(personId)).find(({ provider, workspace }) => replicaIdOf(provider.id, workspace.id) === key);
    if (!closed) {
      return false;
    }
    await this.#options.people.open(personId, { providerId: closed.provider.id, workspaceId: closed.workspace.id, userId: closed.userId });
    return true;
  }

  async close(personId: string, key: string): Promise<void> {
    const { people, engine } = this.#options;
    const link = await this.#linkTo(personId, key);
    if (link) {
      await people.close(personId, link);
      engine.disconnect(link.providerId, link.userId, link.workspaceId);
    }
  }

  async member(personId: string, key: string): Promise<Member | null> {
    const { accounts, engine } = this.#options;
    const link = await this.#linkTo(personId, key);
    const provider = link && accounts.find(link.providerId);
    if (!link || !provider || this.#allowed(provider, [{ id: link.workspaceId, name: '' }]).length === 0) {
      return null;
    }
    return (await accounts.isActive(link.providerId, link.userId)) ? engine.member(link.providerId, link.workspaceId, link.userId) : null;
  }

  async members(personId: string, keys?: readonly string[]): Promise<Member[]> {
    const wanted = keys ?? (await this.keysOf(personId));
    const members = await Promise.all(wanted.map((key) => this.member(personId, key)));
    return members.filter((member) => member !== null);
  }

  async keysOf(personId: string): Promise<string[]> {
    return (await this.#options.people.openWorkspaces(personId)).map(({ providerId, workspaceId }) => replicaIdOf(providerId, workspaceId));
  }

  home(personId: string): Promise<Reader> {
    return this.#options.engine.home(personId);
  }

  async #closedOf(personId: string): Promise<{ provider: Provider; workspace: AccountWorkspace; userId: string }[]> {
    const { accounts, people } = this.#options;
    const open = await people.openWorkspaces(personId);
    const openKeys = new Set(open.map(({ providerId, workspaceId }) => replicaIdOf(providerId, workspaceId)));
    const own = accounts
      .providers()
      .filter(({ isBuiltIn }) => isBuiltIn)
      .map(({ id }) => ({ providerId: id, userId: personId }));
    const known = new Map([...open, ...own].map(({ providerId, userId }) => [`${providerId}/${userId}`, { providerId, userId }]));
    const closed = [];
    for (const { providerId, userId } of known.values()) {
      const provider = accounts.find(providerId);
      for (const workspace of provider ? await this.#workspacesOf(provider, userId) : []) {
        if (provider && !openKeys.has(replicaIdOf(providerId, workspace.id))) {
          closed.push({ provider, workspace, userId });
        }
      }
    }
    return closed;
  }

  async #linkTo(personId: string, key: string): Promise<WorkspaceLink | undefined> {
    const links = await this.#options.people.openWorkspaces(personId);
    return links.find(({ providerId, workspaceId }) => replicaIdOf(providerId, workspaceId) === key);
  }

  async #workspacesOf(provider: Provider, userId: string): Promise<AccountWorkspace[]> {
    const profile = await this.#options.accounts.profile(provider.id, userId);
    return this.#allowed(provider, profile?.workspaces ?? []);
  }

  #allowed({ isBuiltIn }: Provider, workspaces: AccountWorkspace[]): AccountWorkspace[] {
    const allowed = this.#options.config.asana.workspaces;
    return isBuiltIn || allowed.length === 0 ? workspaces : workspaces.filter(({ id }) => allowed.includes(id));
  }
}

export function providerInfoOf({ id, name, oauth, token }: Provider): ProviderInfo {
  return { id, name, oauth: oauth !== null, token };
}

function referenceTo(provider: Provider, { id, name }: AccountWorkspace): WorkspaceReference {
  return { key: replicaIdOf(provider.id, id), id, name, provider: { id: provider.id, name: provider.name } };
}
