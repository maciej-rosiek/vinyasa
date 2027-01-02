import { BUILT_IN_PROVIDER, HOME } from '@vinyasa/core';
import type { InvitationPreview, NewInvitation, NewWorkspace, SentInvitation, WorkspaceDetails, WorkspaceRole } from '@vinyasa/core';
import type { People } from '../auth/index.ts';
import type { Config } from '../config/index.ts';
import { mailSender } from '../mail/index.ts';
import type { SendMail } from '../mail/index.ts';
import { ProviderError } from '../providers/port.ts';
import type { OwnWorkspaces } from '../providers/vinyasa/index.ts';
import { replicaIdOf } from '../sync/index.ts';
import type { Accounts, Member, SyncEngine } from '../sync/index.ts';
import type { Workspaces } from './workspaces.ts';

const KEY_PREFIX = replicaIdOf(BUILT_IN_PROVIDER, '');

export interface TeamOptions {
  config: Config;
  people: People;
  accounts: Accounts;
  engine: SyncEngine;
  workspaces: Workspaces;
  own: OwnWorkspaces;
}

export class Team {
  readonly #options: TeamOptions;
  readonly #send: SendMail | null;

  constructor(options: TeamOptions) {
    this.#options = options;
    this.#send = options.config.mail && mailSender(options.config.mail);
  }

  async create(personId: string, { name, prefix }: NewWorkspace): Promise<string> {
    const { config, own } = this.#options;
    if (!config.ownWorkspaces) {
      throw new ProviderError('rejected', 'This server does not let you create workspaces');
    }
    return this.#enter(personId, await own.create(personId, name, prefix ?? null));
  }

  details(personId: string, key: string): Promise<WorkspaceDetails> {
    return this.#options.own.details(idIn(key), personId);
  }

  async rename(personId: string, key: string, name: string): Promise<void> {
    await this.#options.own.rename(idIn(key), personId, name);
    await this.#announceToMembers(personId, key);
  }

  async invite(personId: string, key: string, { email, role }: NewInvitation): Promise<SentInvitation> {
    const { config, people, own } = this.#options;
    if (!people.isAllowed(email, true)) {
      throw new ProviderError('rejected', `${email} may not sign in to this server. Add the address to SIGNUP_ALLOW first`);
    }
    const { token, workspaceName } = await own.invite(idIn(key), personId, email, role);
    const link = `${config.origin}/join#${token}`;
    return { link, mailed: await this.#mail(personId, email, workspaceName, link) };
  }

  takeBack(personId: string, key: string, invitationId: string): Promise<void> {
    return this.#options.own.takeBack(idIn(key), personId, invitationId);
  }

  preview(token: string): Promise<InvitationPreview | null> {
    return this.#options.own.openInvitation(token);
  }

  async join(personId: string, token: string): Promise<string> {
    const { own } = this.#options;
    const key = await this.#enter(personId, await own.accept(token, personId));
    await this.#announceToMembers(personId, key);
    return key;
  }

  async changeRole(personId: string, key: string, memberId: string, role: WorkspaceRole): Promise<void> {
    await this.#options.own.changeRole(idIn(key), personId, memberId, role);
    await this.#announceToMembers(personId, key);
  }

  async removeMember(personId: string, key: string, memberId: string): Promise<void> {
    const { engine, own, people } = this.#options;
    const workspaceId = idIn(key);
    const { ownerId, changedTaskIds } = await own.removeMember(workspaceId, personId, memberId);
    await people.close(memberId, { providerId: BUILT_IN_PROVIDER, workspaceId });
    await engine.leaveWorkspace(await this.#member(workspaceId, memberId));
    engine.announceSession({ providerId: HOME, userId: memberId });
    const owner = await this.#member(workspaceId, ownerId);
    await engine.refreshTasks(owner, changedTaskIds);
    await engine.refreshWorkspace(owner);
  }

  async delete(personId: string, key: string): Promise<void> {
    const { engine, own, people } = this.#options;
    const workspaceId = idIn(key);
    const member = await this.#member(workspaceId, personId);
    const memberIds = await own.delete(workspaceId, personId);
    for (const memberId of memberIds) {
      await people.close(memberId, { providerId: BUILT_IN_PROVIDER, workspaceId });
    }
    await engine.deleteWorkspace(member, memberIds);
    memberIds.forEach((userId) => engine.announceSession({ providerId: HOME, userId }));
  }

  async renamePerson(personId: string, name: string): Promise<void> {
    const { engine, own, people } = this.#options;
    await people.rename(personId, name);
    for (const { id } of await own.of(personId)) {
      await engine.refreshWorkspace(await this.#member(id, personId));
    }
    engine.announceSession({ providerId: HOME, userId: personId });
  }

  async #enter(personId: string, workspaceId: string): Promise<string> {
    const { accounts, engine, people } = this.#options;
    await accounts.signIn(BUILT_IN_PROVIDER, { kind: 'token', token: personId });
    await people.open(personId, { providerId: BUILT_IN_PROVIDER, workspaceId, userId: personId });
    await engine.refreshWorkspace(await this.#member(workspaceId, personId));
    engine.announceSession({ providerId: HOME, userId: personId });
    return replicaIdOf(BUILT_IN_PROVIDER, workspaceId);
  }

  #member(workspaceId: string, personId: string): Promise<Member> {
    return this.#options.engine.member(BUILT_IN_PROVIDER, workspaceId, personId);
  }

  async #announceToMembers(personId: string, key: string): Promise<void> {
    const { engine, own } = this.#options;
    const { members } = await own.details(idIn(key), personId);
    members.forEach((member) => engine.announceSession({ providerId: HOME, userId: member.personId }));
  }

  async #mail(personId: string, email: string, workspaceName: string, link: string): Promise<boolean> {
    if (!this.#send) {
      return false;
    }
    const inviter = (await this.#options.people.find(personId))?.name ?? 'Somebody';
    try {
      await this.#send({
        to: email,
        link,
        subject: `${inviter} invited you to ${workspaceName} in Vinyasa`,
        text: [
          `${inviter} invited you to the workspace ${workspaceName} in Vinyasa. Open this link to join:`,
          link,
          `The invitation is for ${email}. If you do not know why you got it, ignore this mail.`,
        ].join('\n\n'),
      });
      return true;
    } catch (error) {
      console.warn('an invitation could not be sent', error);
      return false;
    }
  }
}

function idIn(key: string): string {
  if (!key.startsWith(KEY_PREFIX)) {
    throw new ProviderError('rejected', 'Change this workspace in its task tracker');
  }
  return key.slice(KEY_PREFIX.length);
}
