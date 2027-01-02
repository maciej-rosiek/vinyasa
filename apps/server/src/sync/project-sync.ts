import { POSITION_STEP } from '@vinyasa/core';
import { randomBytes } from 'node:crypto';
import { isGone } from '../providers/port.ts';
import type { TaskSnapshot } from '../providers/port.ts';
import { findOne, tables } from '../storage/index.ts';
import type { Database, Queries, RowOf } from '../storage/index.ts';
import type { Member } from './member.ts';
import { projectScope } from './scopes.ts';
import { applyOrder, removeTasks, setTaskScopes, writeTasks } from './task-writer.ts';
import type { PlacementKey } from './task-writer.ts';
import { forgetTasks, refreshTaskDetails } from './workspace-sync.ts';

const MAX_SINGLE_REFRESHES = 100;
const MAX_ORDER_REFRESHES = 5;

export type ProjectSync = RowOf<typeof tables.projectSyncs>;

export interface KnownProject {
  hasWebhook: boolean;
}

export class ProjectSyncs {
  readonly #database: Database;
  readonly #known = new Map<string, Map<string, KnownProject>>();
  readonly #withFreshLayout = new Set<string>();

  constructor(database: Database) {
    this.#database = database;
  }

  async learn(replicaId: string): Promise<void> {
    const syncs = await this.#database.find(tables.projectSyncs, { replica: replicaId });
    this.#known.set(
      replicaId,
      new Map(syncs.map(({ project_id, webhook_secret }) => [project_id, { hasWebhook: webhook_secret !== null }])),
    );
  }

  known(replicaId: string): ReadonlyMap<string, KnownProject> {
    return this.#known.get(replicaId) ?? new Map();
  }

  needsLayout(replicaId: string, projectId: string): boolean {
    return !this.#withFreshLayout.has(`${replicaId}/${projectId}`);
  }

  rememberLayout(replicaId: string, projectId: string): void {
    this.#withFreshLayout.add(`${replicaId}/${projectId}`);
  }

  find(replicaId: string, projectId: string): Promise<ProjectSync | undefined> {
    return findOne(this.#database, tables.projectSyncs, { replica: replicaId, project_id: projectId });
  }

  findByWebhook(key: string): Promise<ProjectSync | undefined> {
    return findOne(this.#database, tables.projectSyncs, { webhook_key: key });
  }

  async saveCursor(replicaId: string, projectId: string, cursor: string, userId: string, queries: Queries = this.#database): Promise<void> {
    await queries.upsert(
      tables.projectSyncs,
      [{ replica: replicaId, project_id: projectId, cursor, synced_by: userId, webhook_key: null, webhook_secret: null }],
      ['cursor', 'synced_by'],
    );
    this.#remember(replicaId, projectId, this.known(replicaId).get(projectId) ?? { hasWebhook: false });
  }

  async forget(replicaId: string, projectId: string): Promise<void> {
    await this.#database.remove(tables.projectSyncs, { replica: replicaId, project_id: projectId });
    this.#known.get(replicaId)?.delete(projectId);
  }

  async startWebhook(replicaId: string, projectId: string): Promise<string> {
    const key = randomBytes(24).toString('hex');
    const webhook = { webhook_key: key, webhook_secret: null };
    await this.#database.update(tables.projectSyncs, { replica: replicaId, project_id: projectId }, webhook);
    this.#remember(replicaId, projectId, { hasWebhook: false });
    return key;
  }

  async saveWebhookSecret({ replica, project_id, webhook_key }: ProjectSync, secret: string): Promise<void> {
    await this.#database.update(tables.projectSyncs, { replica, project_id, webhook_key }, { webhook_secret: secret });
    this.#remember(replica, project_id, { hasWebhook: true });
  }

  #remember(replicaId: string, projectId: string, project: KnownProject): void {
    this.#known.get(replicaId)?.set(projectId, project);
  }
}

export async function loadProject(syncs: ProjectSyncs, member: Member, projectId: string, inBackground: boolean): Promise<void> {
  const { replica, userId } = member;
  const connection = inBackground ? member.connection.background() : member.connection;
  const snapshot = await connection.loadProject(projectId);
  const positions = new Map(snapshot.tasks.map(({ task }, index) => [task.id, (index + 1) * POSITION_STEP]));
  await replica.change(async (draft) => {
    await writeTasks(draft, snapshot.tasks, {
      userId,
      position: (taskId, placement) => (placement.projectId === projectId ? (positions.get(taskId) ?? null) : null),
    });
    const scope = projectScope(projectId);
    const missing = (await draft.idsIn(scope, 'task')).filter((taskId) => !positions.has(taskId));
    await draft.prefetch(missing.map((id) => ({ kind: 'task', id })));
    for (const taskId of missing) {
      if ((await draft.read('task', taskId))?.placements.some((placement) => placement.projectId === projectId)) {
        await setTaskScopes(draft, taskId, new Set(), new Set([scope]));
      }
    }
    await draft.put('project', { ...snapshot.project, loaded: true });
    await syncs.saveCursor(replica.id, projectId, snapshot.cursor, userId, draft.queries);
  });
  syncs.rememberLayout(replica.id, projectId);
}

export async function pollProject(syncs: ProjectSyncs, member: Member, projectId: string, inBackground: boolean): Promise<void> {
  const { replica, userId } = member;
  const sync = await syncs.find(replica.id, projectId);
  if (!sync) {
    return loadProject(syncs, member, projectId, inBackground);
  }
  const connection = inBackground ? member.connection.background() : member.connection;
  const changes = await connection.changes(projectId, sync.cursor);
  if (changes.kind === 'expired' || changes.changedTaskIds.length > MAX_SINGLE_REFRESHES) {
    return loadProject(syncs, member, projectId, inBackground);
  }
  if (changes.projectChanged || syncs.needsLayout(replica.id, projectId)) {
    const project = await connection.project(projectId);
    await replica.change((draft) => draft.put('project', { ...project, loaded: true }));
    syncs.rememberLayout(replica.id, projectId);
  }
  if (changes.deletedTaskIds.length > 0) {
    await replica.change((draft) => removeTasks(draft, changes.deletedTaskIds));
  }
  if (changes.changedTaskIds.length > 0) {
    await refreshOrders(member, await refreshChangedTasks(member, changes.changedTaskIds, inBackground), inBackground);
  }
  for (const taskId of changes.discussedTaskIds) {
    if ((await replica.read('thread', taskId)) !== null) {
      await refreshTaskDetails(member, taskId, inBackground);
    }
  }
  await syncs.saveCursor(replica.id, projectId, changes.cursor, userId);
}

async function refreshChangedTasks(member: Member, taskIds: string[], inBackground: boolean): Promise<PlacementKey[]> {
  const connection = inBackground ? member.connection.background() : member.connection;
  const snapshots: TaskSnapshot[] = [];
  const gone: string[] = [];
  await Promise.all(
    taskIds.map(async (taskId) => {
      try {
        snapshots.push(await connection.task(taskId));
      } catch (error) {
        if (!isGone(error)) {
          throw error;
        }
        gone.push(taskId);
      }
    }),
  );
  if (gone.length > 0) {
    await forgetTasks(member, gone);
  }
  return member.replica.change((draft) => writeTasks(draft, snapshots, { userId: member.userId }));
}

async function refreshOrders(member: Member, moved: PlacementKey[], inBackground: boolean): Promise<void> {
  const connection = inBackground ? member.connection.background() : member.connection;
  const distinct = new Map(moved.map((placement) => [`${placement.projectId}/${placement.statusId}`, placement]));
  for (const placement of [...distinct.values()].slice(0, MAX_ORDER_REFRESHES)) {
    const order = await connection.taskOrder(placement.projectId, placement.statusId);
    if (order) {
      await member.replica.change((draft) => applyOrder(draft, placement, order));
    }
  }
}
