import { POSITION_STEP } from '@vinyasa/core';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { isGone } from '../providers/port.ts';
import type { TaskSnapshot } from '../providers/port.ts';
import { readRow, readRows, write } from '../storage/index.ts';
import type { Database, Queries } from '../storage/index.ts';
import type { Member } from './member.ts';
import { projectScope } from './scopes.ts';
import { applyOrder, removeTasks, setTaskScopes, writeTasks } from './task-writer.ts';
import type { PlacementKey } from './task-writer.ts';
import { forgetTasks, refreshTaskDetails } from './workspace-sync.ts';

const MAX_SINGLE_REFRESHES = 100;
const MAX_ORDER_REFRESHES = 5;

const projectSyncRow = z.object({
  project_id: z.string(),
  cursor: z.string(),
  synced_by: z.string(),
  webhook_key: z.string().nullable(),
  webhook_secret: z.string().nullable(),
});

const webhookRow = projectSyncRow.extend({ replica: z.string() });

export type ProjectSync = z.infer<typeof projectSyncRow>;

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
    const syncs = await readRows(this.#database, projectSyncRow, 'SELECT * FROM project_syncs WHERE replica = ?', replicaId);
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
    const sql = 'SELECT * FROM project_syncs WHERE replica = ? AND project_id = ?';
    return readRow(this.#database, projectSyncRow, sql, replicaId, projectId);
  }

  findByWebhook(key: string): Promise<z.infer<typeof webhookRow> | undefined> {
    return readRow(this.#database, webhookRow, 'SELECT * FROM project_syncs WHERE webhook_key = ?', key);
  }

  async saveCursor(replicaId: string, projectId: string, cursor: string, userId: string, queries: Queries = this.#database): Promise<void> {
    await write(
      queries,
      `INSERT INTO project_syncs (replica, project_id, cursor, synced_by) VALUES (?, ?, ?, ?)
       ON CONFLICT (replica, project_id) DO UPDATE SET cursor = excluded.cursor, synced_by = excluded.synced_by`,
      replicaId,
      projectId,
      cursor,
      userId,
    );
    this.#remember(replicaId, projectId, this.known(replicaId).get(projectId) ?? { hasWebhook: false });
  }

  async startWebhook(replicaId: string, projectId: string): Promise<string> {
    const key = randomBytes(24).toString('hex');
    const sql = 'UPDATE project_syncs SET webhook_key = ?, webhook_secret = NULL WHERE replica = ? AND project_id = ?';
    await write(this.#database, sql, key, replicaId, projectId);
    this.#remember(replicaId, projectId, { hasWebhook: false });
    return key;
  }

  async saveWebhookSecret({ replica, project_id, webhook_key }: z.infer<typeof webhookRow>, secret: string): Promise<void> {
    await write(this.#database, 'UPDATE project_syncs SET webhook_secret = ? WHERE webhook_key = ?', secret, webhook_key);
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
