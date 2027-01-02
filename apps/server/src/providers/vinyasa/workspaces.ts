import type { InvitationPreview, WorkspaceDetails, WorkspaceMember, WorkspaceRole } from '@vinyasa/core';
import { randomUUID } from 'node:crypto';
import { hashOfToken, newToken } from '../../auth/tokens.ts';
import { findOne, tables } from '../../storage/index.ts';
import type { Database, Queries, RowOf } from '../../storage/index.ts';
import { ProviderError } from '../port.ts';
import type { AccountWorkspace } from '../port.ts';
import type { FileStore } from './files.ts';
import { saveProject } from './manage.ts';
import { managesWorkspace, membershipOf, projectsIn } from './membership.ts';
import type { Membership } from './membership.ts';
import { allTasks, revisionsOf, saveTask } from './stored-tasks.ts';

const DAY_MS = 86_400_000;
const INVITATION_DAYS = 14;
const MAX_OPEN_INVITATIONS = 100;
const MAX_PREFIX_LENGTH = 5;

export class OwnWorkspaces {
  readonly #database: Database;
  readonly #files: FileStore;

  constructor(database: Database, files: FileStore) {
    this.#database = database;
    this.#files = files;
  }

  async of(personId: string): Promise<AccountWorkspace[]> {
    const memberships = await this.#database.find(tables.ownMembers, { person_id: personId }, { orderBy: 'joined_at' });
    const ids = memberships.map(({ workspace_id }) => workspace_id);
    const names = new Map((await this.#database.find(tables.ownWorkspaces, { id: { in: ids } })).map(({ id, name }) => [id, name]));
    return memberships.flatMap(({ workspace_id: id, role }) => {
      const name = names.get(id);
      return name === undefined ? [] : [{ id, name, role }];
    });
  }

  async create(personId: string, name: string, prefix: string | null): Promise<string> {
    const id = randomUUID();
    await this.#database.transaction(async (queries) => {
      await queries.upsert(tables.revisions, [{ replica: revisionsOf(id), value: 0 }], []);
      await queries.insert(tables.ownWorkspaces, {
        id,
        name,
        prefix: prefix ?? prefixOf(name),
        last_number: 0,
        created_at: Date.now(),
      });
      await queries.insert(tables.ownMembers, { workspace_id: id, person_id: personId, role: 'owner', joined_at: Date.now() });
    });
    return id;
  }

  async details(workspaceId: string, personId: string): Promise<WorkspaceDetails> {
    const membership = await membershipOf(this.#database, workspaceId, personId);
    const { workspace, role } = membership;
    const invitations = managesWorkspace(membership)
      ? await this.#database.find(tables.ownInvitations, { workspace_id: workspaceId, expires_at: { above: Date.now() } })
      : [];
    return {
      id: workspace.id,
      name: workspace.name,
      prefix: workspace.prefix,
      role,
      members: await membersOf(this.#database, workspaceId),
      invitations: invitations
        .map(({ id, email, role: invitedRole, expires_at }) => ({ id, email, role: invitedRole, expiresAt: expires_at }))
        .toSorted((left, right) => left.email.localeCompare(right.email)),
    };
  }

  async rename(workspaceId: string, personId: string, name: string): Promise<void> {
    requireManager(await membershipOf(this.#database, workspaceId, personId));
    await this.#database.update(tables.ownWorkspaces, { id: workspaceId }, { name });
  }

  async invite(
    workspaceId: string,
    personId: string,
    email: string,
    role: WorkspaceRole,
  ): Promise<{ token: string; workspaceName: string }> {
    const token = newToken();
    return this.#database.transaction(async (queries) => {
      const membership = await membershipOf(queries, workspaceId, personId);
      requireRoleGiver(membership, role);
      if ((await membersOf(queries, workspaceId)).some((member) => member.email === email)) {
        throw new ProviderError('rejected', `${email} is already a member`);
      }
      await queries.remove(tables.ownInvitations, { workspace_id: workspaceId, expires_at: { below: Date.now() } });
      await queries.remove(tables.ownInvitations, { workspace_id: workspaceId, email });
      if ((await queries.count(tables.ownInvitations, { workspace_id: workspaceId })) >= MAX_OPEN_INVITATIONS) {
        throw new ProviderError('rejected', 'Too many invitations are open. Take some of them back first');
      }
      await queries.insert(tables.ownInvitations, {
        token_hash: hashOfToken(token),
        id: randomUUID(),
        workspace_id: workspaceId,
        email,
        role,
        invited_by: personId,
        expires_at: Date.now() + INVITATION_DAYS * DAY_MS,
      });
      return { token, workspaceName: membership.workspace.name };
    });
  }

  async takeBack(workspaceId: string, personId: string, invitationId: string): Promise<void> {
    requireManager(await membershipOf(this.#database, workspaceId, personId));
    await this.#database.remove(tables.ownInvitations, { workspace_id: workspaceId, id: invitationId });
  }

  async openInvitation(token: string): Promise<InvitationPreview | null> {
    const invitation = await validInvitation(this.#database, token);
    const workspace = invitation && (await findOne(this.#database, tables.ownWorkspaces, { id: invitation.workspace_id }));
    if (!invitation || !workspace) {
      return null;
    }
    const inviter = await findOne(this.#database, tables.people, { id: invitation.invited_by });
    return { workspaceName: workspace.name, email: invitation.email, invitedBy: inviter?.name ?? '' };
  }

  async accept(token: string, personId: string): Promise<string> {
    return this.#database.transaction(async (queries) => {
      const invitation = await validInvitation(queries, token);
      if (!invitation) {
        throw new ProviderError('rejected', 'This invitation was already used, taken back, or it is too old');
      }
      const person = await findOne(queries, tables.people, { id: personId });
      if (person?.email !== invitation.email) {
        throw new ProviderError('rejected', `This invitation is for ${invitation.email}. Sign in with that address`);
      }
      const { workspace_id: workspaceId, role } = invitation;
      await queries.upsert(tables.ownMembers, [{ workspace_id: workspaceId, person_id: personId, role, joined_at: Date.now() }], []);
      await queries.remove(tables.ownInvitations, { token_hash: invitation.token_hash });
      return workspaceId;
    });
  }

  async changeRole(workspaceId: string, personId: string, memberId: string, role: WorkspaceRole): Promise<void> {
    await this.#database.transaction(async (queries) => {
      const membership = await membershipOf(queries, workspaceId, personId);
      const member = await requireOtherMember(queries, membership, memberId);
      if (membership.role !== 'owner') {
        throw new ProviderError('rejected', 'Only the owner can change roles');
      }
      await queries.update(tables.ownMembers, { workspace_id: workspaceId, person_id: member.person_id }, { role });
      if (role === 'owner') {
        await queries.update(tables.ownMembers, { workspace_id: workspaceId, person_id: personId }, { role: 'admin' });
      }
    });
  }

  async removeMember(workspaceId: string, personId: string, memberId: string): Promise<{ ownerId: string; changedTaskIds: string[] }> {
    return this.#database.transaction(async (queries) => {
      const revision = await queries.nextRevision(revisionsOf(workspaceId));
      const membership = await membershipOf(queries, workspaceId, personId);
      if (memberId === personId) {
        if (membership.role === 'owner') {
          throw new ProviderError('rejected', 'Make somebody else the owner first, or delete the workspace');
        }
      } else {
        const { role } = await requireOtherMember(queries, membership, memberId);
        requireRoleGiver(membership, role);
      }
      await queries.remove(tables.ownMembers, { workspace_id: workspaceId, person_id: memberId });
      await queries.remove(tables.ownNotifications, { workspace_id: workspaceId, person_id: memberId });
      const owner = await findOne(queries, tables.ownMembers, { workspace_id: workspaceId, role: 'owner' });
      if (!owner) {
        throw new Error(`the workspace ${workspaceId} has no owner`);
      }
      await takeOutOfProjects(queries, workspaceId, memberId, owner.person_id, revision);
      const concerned = (await allTasks(queries, workspaceId)).filter(
        ({ assigneeId, subscriberIds }) => assigneeId === memberId || subscriberIds.includes(memberId),
      );
      for (const task of concerned) {
        await saveTask(queries, workspaceId, revision, {
          ...task,
          assigneeId: task.assigneeId === memberId ? null : task.assigneeId,
          subscriberIds: task.subscriberIds.filter((id) => id !== memberId),
        });
      }
      return { ownerId: owner.person_id, changedTaskIds: concerned.map(({ id }) => id) };
    });
  }

  async delete(workspaceId: string, personId: string): Promise<string[]> {
    const { memberIds, fileIds } = await this.#database.transaction(async (queries) => {
      if ((await membershipOf(queries, workspaceId, personId)).role !== 'owner') {
        throw new ProviderError('rejected', 'Only the owner can delete the workspace');
      }
      const ofWorkspace = { workspace_id: workspaceId };
      const members = await queries.find(tables.ownMembers, ofWorkspace);
      const files = await queries.find(tables.ownFiles, ofWorkspace);
      await queries.remove(tables.ownNotifications, ofWorkspace);
      await queries.remove(tables.ownFiles, ofWorkspace);
      await queries.remove(tables.ownActivities, ofWorkspace);
      await queries.remove(tables.ownBlockers, ofWorkspace);
      await queries.remove(tables.ownPlacements, ofWorkspace);
      await queries.remove(tables.ownTasks, ofWorkspace);
      await queries.remove(tables.ownLabels, ofWorkspace);
      await queries.remove(tables.ownProjects, ofWorkspace);
      await queries.remove(tables.ownInvitations, ofWorkspace);
      await queries.remove(tables.ownMembers, ofWorkspace);
      await queries.remove(tables.ownWorkspaces, { id: workspaceId });
      await queries.remove(tables.revisions, { replica: revisionsOf(workspaceId) });
      return { memberIds: members.map(({ person_id }) => person_id), fileIds: files.map(({ id }) => id) };
    });
    await this.#files.remove(fileIds);
    return memberIds;
  }
}

async function membersOf(queries: Queries, workspaceId: string): Promise<WorkspaceMember[]> {
  const members = await queries.find(tables.ownMembers, { workspace_id: workspaceId }, { orderBy: 'joined_at' });
  const people = await queries.find(tables.people, { id: { in: members.map(({ person_id }) => person_id) } });
  const byId = new Map(people.map((person) => [person.id, person]));
  return members.flatMap(({ person_id: personId, role }) => {
    const person = byId.get(personId);
    return person ? [{ personId, name: person.name, email: person.email, role }] : [];
  });
}

async function takeOutOfProjects(
  queries: Queries,
  workspaceId: string,
  memberId: string,
  workspaceOwnerId: string,
  revision: number,
): Promise<void> {
  for (const project of (await projectsIn(queries, workspaceId)).values()) {
    if (project.ownerId === memberId || project.memberIds.includes(memberId)) {
      const ownerId = project.ownerId === memberId ? workspaceOwnerId : project.ownerId;
      const others = project.memberIds.filter((id) => id !== memberId);
      const memberIds = ownerId === null ? others : [...new Set([...others, ownerId])];
      await saveProject({ queries, revision }, { ...project, ownerId, memberIds });
    }
  }
}

function validInvitation(queries: Queries, token: string): Promise<RowOf<typeof tables.ownInvitations> | undefined> {
  return findOne(queries, tables.ownInvitations, { token_hash: hashOfToken(token), expires_at: { above: Date.now() } });
}

async function requireOtherMember(
  queries: Queries,
  { workspace, personId }: Membership,
  memberId: string,
): Promise<RowOf<typeof tables.ownMembers>> {
  const member = await findOne(queries, tables.ownMembers, { workspace_id: workspace.id, person_id: memberId });
  if (!member || memberId === personId) {
    throw new ProviderError('rejected', 'There is no such member');
  }
  return member;
}

function requireManager(membership: Membership): void {
  if (!managesWorkspace(membership)) {
    throw new ProviderError('rejected', 'Only the owner and the admins can do this');
  }
}

function requireRoleGiver(membership: Membership, role: WorkspaceRole): void {
  requireManager(membership);
  if (role === 'owner' || (role === 'admin' && membership.role !== 'owner')) {
    throw new ProviderError('rejected', role === 'owner' ? 'A workspace has one owner' : 'Only the owner can choose the admins');
  }
}

function prefixOf(name: string): string {
  const letters = name
    .normalize('NFD')
    .toUpperCase()
    .replaceAll(/[^A-Z]/g, '');
  return letters.slice(0, MAX_PREFIX_LENGTH - 2) || 'WRK';
}
