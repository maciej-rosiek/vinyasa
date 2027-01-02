import { BUILT_IN_PROVIDER } from '@vinyasa/core';
import type { OpenWorkspace, SessionInfo } from '@vinyasa/core';

export function isBuiltIn({ provider }: Pick<OpenWorkspace, 'provider'>): boolean {
  return provider.id === BUILT_IN_PROVIDER;
}

export function builtInWorkspacesOf({ workspaces }: SessionInfo): OpenWorkspace[] {
  return workspaces.filter((workspace) => isBuiltIn(workspace) && workspace.isConnected);
}

export function managesWorkspace({ role }: Pick<OpenWorkspace, 'role'>): boolean {
  return role === 'owner' || role === 'admin';
}
