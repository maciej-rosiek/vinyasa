import { builtInProject, isClosed } from '@vinyasa/core';
import type { CommandOf, ManagementCommand, Project, Status } from '@vinyasa/core';
import { findOne, tables } from '../../storage/index.ts';
import type { Queries } from '../../storage/index.ts';
import { ProviderError } from '../port.ts';
import type { ManagementResult } from '../port.ts';
import { deleteTasks, requireMember, withoutPlacement } from './execute.ts';
import type { Change } from './execute.ts';
import { managesWorkspace, visibleProject } from './membership.ts';
import type { Membership } from './membership.ts';
import { allTasks, saveTask, tasksInProject, withStatusKind } from './stored-tasks.ts';

const NOTHING: StoredManagementResult = { deletedTaskIds: [], changedTaskIds: [], removedFileIds: [] };

export interface StoredManagementResult extends ManagementResult {
  removedFileIds: string[];
}

export async function executeManagement(change: Change, command: ManagementCommand): Promise<StoredManagementResult> {
  const { queries, membership, revision } = change;
  const { workspace, personId } = membership;
  switch (command.type) {
    case 'createProject': {
      if (!(await findOne(queries, tables.ownProjects, { id: command.projectId }))) {
        await queries.insert(tables.ownProjects, {
          id: command.projectId,
          workspace_id: workspace.id,
          revision,
          data: JSON.stringify(builtInProject(command, personId)),
        });
      }
      visibleProject(membershipWith(membership, await storedProject(queries, workspace.id, command.projectId)), command.projectId);
      return NOTHING;
    }
    case 'updateProject':
      return updateProject(change, command);
    case 'setProjectMember': {
      const project = visibleProject(membership, command.projectId);
      if (command.on) {
        await requireMember(change, command.userId);
      } else if (command.userId === project.ownerId) {
        throw new ProviderError('rejected', 'Give the project another owner first');
      } else if (command.userId !== personId && !managesProject(membership, project)) {
        throw new ProviderError('rejected', 'Only the owner of the project can take out other people');
      }
      const others = project.memberIds.filter((id) => id !== command.userId);
      await saveProject(change, { ...project, memberIds: command.on ? [...others, command.userId] : others });
      return NOTHING;
    }
    case 'deleteProject':
      return deleteProject(change, command.projectId);
    case 'saveLabel': {
      const { id, name, color } = command.label;
      const existing = await findOne(queries, tables.ownLabels, { id });
      if (existing && existing.workspace_id !== workspace.id) {
        throw new ProviderError('notFound', 'There is no such label');
      }
      await queries.upsert(tables.ownLabels, [{ id, workspace_id: workspace.id, name, color }], ['name', 'color']);
      return NOTHING;
    }
    case 'deleteLabel':
      return deleteLabel(change, command.labelId);
  }
}

async function updateProject(change: Change, { projectId, changes }: CommandOf<'updateProject'>): Promise<StoredManagementResult> {
  const { membership } = change;
  const project = visibleProject(membership, projectId);
  const {
    name = project.name,
    color = project.color,
    isPrivate = project.isPrivate === true,
    ownerId = project.ownerId,
    startOn = project.startOn,
    dueOn = project.dueOn,
    health = project.health,
    statuses = project.statuses,
  } = changes;
  const isSensitive = isPrivate !== (project.isPrivate === true) || ownerId !== project.ownerId;
  if (isSensitive && !managesProject(membership, project)) {
    throw new ProviderError('rejected', 'Only the owner of the project can change who sees it');
  }
  if (ownerId === null) {
    throw new ProviderError('rejected', 'A project needs an owner');
  }
  await requireMember(change, ownerId);
  const memberIds = [...new Set([...project.memberIds, ownerId, ...(isPrivate ? [membership.personId] : [])])];
  const updated: Project = { ...project, name, color, isPrivate, ownerId, startOn, dueOn, health, statuses, memberIds };
  await saveProject(change, updated);
  if (changes.statuses !== undefined) {
    await moveToNewStatuses(change, project, updated);
  }
  return NOTHING;
}

async function moveToNewStatuses({ queries, membership, revision }: Change, before: Project, after: Project): Promise<void> {
  const successors = new Map(before.statuses.map((status) => [status.id, successorOf(status, after.statuses)]));
  const isSame = before.statuses.every(({ id, kind }) => successors.get(id)?.id === id && successors.get(id)?.kind === kind);
  if (isSame) {
    return;
  }
  for (const task of await tasksInProject(queries, membership.workspace.id, before.id)) {
    const placement = task.placements.find(({ projectId }) => projectId === before.id);
    const former = before.statuses.find(({ id }) => id === placement?.statusId);
    const next = placement && successors.get(placement.statusId);
    if (next && (next.id !== former?.id || next.kind !== former.kind)) {
      const placements = task.placements.map((candidate) => (candidate === placement ? { ...placement, statusId: next.id } : candidate));
      const followsProject = task.placements.length === 1 || task.statusKind === former?.kind;
      const moved = { ...task, placements };
      await saveTask(queries, membership.workspace.id, revision, followsProject ? withStatusKind(moved, next.kind) : moved);
    }
  }
}

function successorOf({ id, kind }: Status, statuses: readonly Status[]): Status | undefined {
  return (
    statuses.find((status) => status.id === id) ??
    statuses.find((status) => status.kind === kind) ??
    statuses.find((status) => isClosed(status.kind) === isClosed(kind)) ??
    statuses[0]
  );
}

async function deleteProject(change: Change, projectId: string): Promise<StoredManagementResult> {
  const { queries, membership, revision } = change;
  const project = visibleProject(membership, projectId);
  if (!managesProject(membership, project)) {
    throw new ProviderError('rejected', 'Only the owner of the project can delete it');
  }
  const tasks = await tasksInProject(queries, membership.workspace.id, projectId);
  const isOnlyHere = ({ placements, parentId }: (typeof tasks)[number]) => placements.length === 1 && parentId === null;
  const kept = tasks.filter((task) => !isOnlyHere(task)).map((task) => withoutPlacement(membership, task, projectId));
  for (const task of kept) {
    await saveTask(queries, membership.workspace.id, revision, task);
  }
  const { deletedTaskIds = [], changedTaskIds = [], removedFileIds = [] } = await deleteTasks(change, tasks.filter(isOnlyHere));
  await queries.remove(tables.ownProjects, { id: projectId });
  const deleted = new Set(deletedTaskIds);
  const changed = new Set([...kept.map(({ id }) => id), ...changedTaskIds]);
  return { deletedTaskIds, changedTaskIds: [...changed].filter((id) => !deleted.has(id)), removedFileIds };
}

async function deleteLabel({ queries, membership, revision }: Change, labelId: string): Promise<StoredManagementResult> {
  const { workspace } = membership;
  await queries.remove(tables.ownLabels, { id: labelId, workspace_id: workspace.id });
  const labelled = (await allTasks(queries, workspace.id)).filter(({ labelIds }) => labelIds.includes(labelId));
  for (const task of labelled) {
    await saveTask(queries, workspace.id, revision, { ...task, labelIds: task.labelIds.filter((id) => id !== labelId) });
  }
  return { ...NOTHING, changedTaskIds: labelled.map(({ id }) => id) };
}

export async function saveProject({ queries, revision }: Pick<Change, 'queries' | 'revision'>, project: Project): Promise<void> {
  await queries.update(tables.ownProjects, { id: project.id }, { revision, data: JSON.stringify(project) });
}

async function storedProject(queries: Queries, workspaceId: string, projectId: string): Promise<Project | null> {
  const row = await findOne(queries, tables.ownProjects, { id: projectId, workspace_id: workspaceId });
  return row ? JSON.parse(row.data) : null;
}

function membershipWith(membership: Membership, project: Project | null): Membership {
  return project ? { ...membership, projects: new Map([...membership.projects, [project.id, project]]) } : membership;
}

function managesProject(membership: Membership, project: Project): boolean {
  return project.ownerId === membership.personId || managesWorkspace(membership);
}
