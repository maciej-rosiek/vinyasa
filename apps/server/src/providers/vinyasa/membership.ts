import type { Project, WorkspaceRole } from '@vinyasa/core';
import { findOne, tables } from '../../storage/index.ts';
import type { Queries, RowOf } from '../../storage/index.ts';
import { ProviderError } from '../port.ts';
import { findTask } from './stored-tasks.ts';
import type { StoredTask } from './stored-tasks.ts';

const MAX_PARENTS = 50;

export interface Membership {
  workspace: RowOf<typeof tables.ownWorkspaces>;
  personId: string;
  role: WorkspaceRole;
  projects: ReadonlyMap<string, Project>;
}

export async function membershipOf(queries: Queries, workspaceId: string, personId: string): Promise<Membership> {
  const workspace = await findOne(queries, tables.ownWorkspaces, { id: workspaceId });
  const member = await findOne(queries, tables.ownMembers, { workspace_id: workspaceId, person_id: personId });
  if (!workspace || !member) {
    throw new ProviderError('notFound', 'You are not a member of this workspace');
  }
  return { workspace, personId, role: member.role, projects: await projectsIn(queries, workspaceId) };
}

export async function projectsIn(queries: Queries, workspaceId: string): Promise<Map<string, Project>> {
  const rows = await queries.find(tables.ownProjects, { workspace_id: workspaceId });
  return new Map(rows.map(({ id, data }) => [id, JSON.parse(data)]));
}

export function managesWorkspace({ role }: Membership): boolean {
  return role !== 'member';
}

export function seesProject(project: Project | undefined, personId: string): project is Project {
  return project !== undefined && (!project.isPrivate || project.ownerId === personId || project.memberIds.includes(personId));
}

export function visibleProject({ projects, personId }: Membership, projectId: string): Project {
  const project = projects.get(projectId);
  if (!seesProject(project, personId)) {
    throw new ProviderError('notFound', 'There is no such project, or you have no access to it');
  }
  return project;
}

export async function readsTask(
  queries: Queries,
  projects: ReadonlyMap<string, Project>,
  personId: string,
  wanted: StoredTask,
): Promise<boolean> {
  let task: StoredTask | undefined = wanted;
  for (let depth = 0; task && depth < MAX_PARENTS; depth += 1) {
    if (readsDirectly(projects, personId, task)) {
      return true;
    }
    task = task.parentId === null ? undefined : (await findTask(queries, task.parentId))?.task;
  }
  return false;
}

function readsDirectly(projects: ReadonlyMap<string, Project>, personId: string, task: StoredTask): boolean {
  const isLoose = task.parentId === null && task.placements.length === 0;
  return (
    task.assigneeId === personId ||
    (isLoose && (task.creatorId === personId || task.subscriberIds.includes(personId))) ||
    task.placements.some(({ projectId }) => seesProject(projects.get(projectId), personId))
  );
}

export async function readableTask(
  queries: Queries,
  personId: string,
  taskId: string,
): Promise<{ task: StoredTask; membership: Membership }> {
  const found = await findTask(queries, taskId);
  if (found) {
    const membership = await membershipOf(queries, found.workspaceId, personId);
    if (await readsTask(queries, membership.projects, personId, found.task)) {
      return { task: found.task, membership };
    }
  }
  throw new ProviderError('notFound', 'There is no such issue, or you have no access to it');
}
