export const WORKSPACE_SCOPE = 'workspace';

export function projectScope(projectId: string): string {
  return `project:${projectId}`;
}

export function repositoryScope(repositoryId: string): string {
  return `repository:${repositoryId}`;
}

export function userScope(userId: string): string {
  return `user:${userId}`;
}
