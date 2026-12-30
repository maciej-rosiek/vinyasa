import { projectIdOfSource } from '@vinyasa/core';
import type { View } from '@vinyasa/core';
import { ProviderError } from '../providers/port.ts';
import type { Member } from './member.ts';
import { WORKSPACE_SCOPE, projectScope, userScope } from './scopes.ts';

export async function saveView({ replica, userId }: Member, view: View): Promise<string> {
  await replica.change(async (draft) => {
    const existing = await draft.read('view', view.id);
    const scopes = await draft.scopesOf('view', view.id);
    const grants = await draft.grantsOf(userId);
    if (existing === null || isOwner(existing, scopes, userId)) {
      const owned = { ...view, ownerId: userId };
      const audience = audienceOf(owned);
      if (audience !== null && !grants.has(audience)) {
        throw new ProviderError('rejected', 'You cannot share a view of a project that you cannot see');
      }
      await draft.setScopes('view', view.id, new Set([userScope(userId), ...(audience === null ? [] : [audience])]), scopes);
      await draft.put('view', owned);
      return;
    }
    if (existing.sharing !== 'editable' || scopes.isDisjointFrom(grants)) {
      throw new ProviderError('rejected', 'Only the person who made this view can change it');
    }
    await draft.put('view', { ...existing, name: view.name, display: view.display });
  });
  return view.id;
}

export async function deleteView({ replica, userId }: Member, id: string): Promise<string> {
  await replica.change(async (draft) => {
    const existing = await draft.read('view', id);
    if (existing !== null && !isOwner(existing, await draft.scopesOf('view', id), userId)) {
      throw new ProviderError('rejected', 'Only the person who made this view can delete it');
    }
    await draft.remove('view', id);
  });
  return id;
}

function isOwner({ ownerId }: View, scopes: ReadonlySet<string>, userId: string): boolean {
  return ownerId === undefined ? scopes.size === 0 || scopes.has(userScope(userId)) : ownerId === userId;
}

function audienceOf({ source, sharing }: View): string | null {
  if (sharing === undefined) {
    return null;
  }
  const projectId = projectIdOfSource(source);
  return projectId === null ? WORKSPACE_SCOPE : projectScope(projectId);
}
