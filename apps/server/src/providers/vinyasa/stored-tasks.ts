import { PERSONAL_STATUSES, isClosed } from '@vinyasa/core';
import type { Placement, Priority, Project, RichNode, Status, StatusKind } from '@vinyasa/core';
import { findOne, tables } from '../../storage/index.ts';
import type { Queries, RowOf } from '../../storage/index.ts';
import type { TaskSnapshot } from '../port.ts';
import type { Membership } from './membership.ts';

const IDS_PER_READ = 1_000;
const DELETED = '{}';

export interface StoredPlacement {
  projectId: string;
  statusId: string;
  position: number;
}

export interface StoredTask {
  id: string;
  number: number;
  parentId: string | null;
  assigneeId: string | null;
  title: string;
  statusKind: StatusKind;
  placements: StoredPlacement[];
  priority: Priority;
  estimate: number | null;
  labelIds: string[];
  creatorId: string;
  subscriberIds: string[];
  startOn: string | null;
  dueOn: string | null;
  childPosition: number | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  description: RichNode;
}

export function revisionsOf(workspaceId: string): string {
  return `own:${workspaceId}`;
}

export async function findTask(queries: Queries, id: string): Promise<{ task: StoredTask; workspaceId: string } | null> {
  const row = await findOne(queries, tables.ownTasks, { id, is_deleted: 0 });
  return row ? { task: taskIn(row), workspaceId: row.workspace_id } : null;
}

export async function findTasks(queries: Queries, workspaceId: string, ids: readonly string[]): Promise<StoredTask[]> {
  const tasks: StoredTask[] = [];
  for (const chunk of chunksOf(ids)) {
    const rows = await queries.find(tables.ownTasks, { workspace_id: workspaceId, is_deleted: 0, id: { in: chunk } });
    tasks.push(...rows.map(taskIn));
  }
  return tasks;
}

export async function tasksInProject(queries: Queries, workspaceId: string, projectId: string): Promise<StoredTask[]> {
  const placements = await queries.find(tables.ownPlacements, { project_id: projectId });
  return findTasks(
    queries,
    workspaceId,
    placements.map(({ task_id }) => task_id),
  );
}

export async function allTasks(queries: Queries, workspaceId: string): Promise<StoredTask[]> {
  return (await queries.find(tables.ownTasks, { workspace_id: workspaceId, is_deleted: 0 })).map(taskIn);
}

export async function childrenOf(queries: Queries, parentId: string): Promise<StoredTask[]> {
  return (await queries.find(tables.ownTasks, { parent_id: parentId, is_deleted: 0 })).map(taskIn);
}

export function siblingPosition({ childPosition, createdAt }: StoredTask): number {
  return childPosition ?? Date.parse(createdAt);
}

export async function saveTask(queries: Queries, workspaceId: string, revision: number, task: StoredTask): Promise<void> {
  const saved = { ...task, updatedAt: laterThan(task.updatedAt) };
  await queries.upsert(
    tables.ownTasks,
    [
      {
        id: saved.id,
        workspace_id: workspaceId,
        number: saved.number,
        revision,
        parent_id: saved.parentId,
        assignee_id: saved.assigneeId,
        is_loose: saved.parentId === null && saved.placements.length === 0 ? 1 : 0,
        is_deleted: 0,
        data: JSON.stringify(saved),
      },
    ],
    ['revision', 'parent_id', 'assignee_id', 'is_loose', 'data'],
  );
  const projectIds = saved.placements.map(({ projectId }) => projectId);
  await queries.remove(tables.ownPlacements, { task_id: saved.id, project_id: { notIn: projectIds } });
  await queries.upsert(
    tables.ownPlacements,
    projectIds.map((projectId) => ({ task_id: saved.id, project_id: projectId, workspace_id: workspaceId })),
    [],
  );
}

export async function eraseTasks(queries: Queries, revision: number, ids: readonly string[]): Promise<string[]> {
  const fileIds: string[] = [];
  for (const chunk of chunksOf(ids)) {
    const ofTasks = { task_id: { in: chunk } };
    fileIds.push(...(await queries.find(tables.ownFiles, ofTasks)).map(({ id }) => id));
    await queries.update(
      tables.ownTasks,
      { id: { in: chunk } },
      { revision, is_deleted: 1, is_loose: 0, parent_id: null, assignee_id: null, data: DELETED },
    );
    await queries.remove(tables.ownPlacements, ofTasks);
    await queries.remove(tables.ownBlockers, ofTasks);
    await queries.remove(tables.ownBlockers, { blocker_id: { in: chunk } });
    await queries.remove(tables.ownActivities, ofTasks);
    await queries.remove(tables.ownNotifications, ofTasks);
    await queries.remove(tables.ownFiles, ofTasks);
  }
  return fileIds;
}

export async function snapshotsOf(
  queries: Queries,
  { workspace, projects }: Membership,
  tasks: readonly StoredTask[],
): Promise<TaskSnapshot[]> {
  const childCounts = new Map<string, number>();
  for (const chunk of chunksOf(tasks.map(({ id }) => id))) {
    for (const { parent_id } of await queries.find(tables.ownTasks, { parent_id: { in: chunk }, is_deleted: 0 })) {
      childCounts.set(parent_id ?? '', (childCounts.get(parent_id ?? '') ?? 0) + 1);
    }
  }
  return tasks.map(({ number, description, placements, ...task }) => ({
    task: {
      ...task,
      key: `${workspace.prefix}-${number}`,
      placements: placements.flatMap((placement) => presentPlacement(projects, placement)),
      childCount: childCounts.get(task.id) ?? 0,
      properties: {},
      url: '',
    },
    description: { id: task.id, body: description, editable: true },
  }));
}

function presentPlacement(projects: ReadonlyMap<string, Project>, placement: StoredPlacement): Placement[] {
  const status = statusIn(projects, placement);
  return status ? [{ ...placement, statusName: status.name, statusKind: status.kind }] : [];
}

export function statusIn(projects: ReadonlyMap<string, Project>, { projectId, statusId }: StoredPlacement): Status | undefined {
  const statuses = projects.get(projectId)?.statuses ?? [];
  return statuses.find(({ id }) => id === statusId) ?? statuses[0];
}

export function withStatusKind(task: StoredTask, statusKind: StatusKind): StoredTask {
  return { ...task, statusKind, completedAt: isClosed(statusKind) ? (task.completedAt ?? new Date().toISOString()) : null };
}

export function personalStatus(statusId: string): Status | undefined {
  return PERSONAL_STATUSES.find(({ id }) => id === statusId);
}

export function chunksOf<T>(items: readonly T[]): T[][] {
  const chunks: T[][] = [];
  for (let start = 0; start < items.length; start += IDS_PER_READ) {
    chunks.push(items.slice(start, start + IDS_PER_READ));
  }
  return chunks;
}

function laterThan(instant: string): string {
  return new Date(Math.max(Date.now(), Date.parse(instant) + 1)).toISOString();
}

function taskIn({ data }: RowOf<typeof tables.ownTasks>): StoredTask {
  return JSON.parse(data);
}
