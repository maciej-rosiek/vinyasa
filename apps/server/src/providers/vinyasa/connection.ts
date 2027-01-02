import type { Activity, Notification } from '@vinyasa/core';
import { randomUUID } from 'node:crypto';
import { findOne, tables } from '../../storage/index.ts';
import type { Database, Queries } from '../../storage/index.ts';
import { ProviderError } from '../port.ts';
import type { CommandResult, ProviderConnection } from '../port.ts';
import { executeCommand } from './execute.ts';
import type { Change } from './execute.ts';
import type { FileStore } from './files.ts';
import { executeManagement } from './manage.ts';
import { membershipOf, readableTask, readsTask, seesProject, visibleProject } from './membership.ts';
import type { Membership } from './membership.ts';
import { childrenOf, findTasks, revisionsOf, saveTask, siblingPosition, snapshotsOf, tasksInProject } from './stored-tasks.ts';
import type { OwnWorkspaces } from './workspaces.ts';

const MAX_NOTIFICATIONS = 100;
const MAX_FILE_BYTES = 25 * 1_048_576;
const IMAGE_TYPE = /^image\/(png|jpeg|gif|webp|avif)$/;

export interface ConnectionOptions {
  database: Database;
  workspaces: OwnWorkspaces;
  files: FileStore;
  personId: string;
}

export function builtInConnection({ database, workspaces, files, personId }: ConnectionOptions): ProviderConnection {
  const inWorkspace = <T>(workspaceId: string, work: (change: Change) => Promise<T>): Promise<T> =>
    database.transaction(async (queries) => {
      await membershipOf(queries, workspaceId, personId);
      const revision = await queries.nextRevision(revisionsOf(workspaceId));
      return work({ queries, revision, membership: await membershipOf(queries, workspaceId, personId) });
    });

  const projectMembership = async (queries: Queries, projectId: string): Promise<Membership> => {
    const row = await findOne(queries, tables.ownProjects, { id: projectId });
    if (!row) {
      throw new ProviderError('notFound', 'There is no such project, or you have no access to it');
    }
    return membershipOf(queries, row.workspace_id, personId);
  };

  const revisionOf = async (workspaceId: string) =>
    (await findOne(database, tables.revisions, { replica: revisionsOf(workspaceId) }))?.value ?? 0;

  const subIssues = async (taskId: string) => {
    const { membership } = await readableTask(database, personId, taskId);
    const children = await childrenOf(database, taskId);
    return snapshotsOf(
      database,
      membership,
      children.toSorted((left, right) => siblingPosition(left) - siblingPosition(right)),
    );
  };

  const connection: ProviderConnection = {
    background: () => connection,

    async account() {
      const person = await findOne(database, tables.people, { id: personId });
      if (!person) {
        throw new ProviderError('unauthorized', 'This person is not known');
      }
      return {
        user: { id: person.id, name: person.name, email: person.email, photo: null },
        workspaces: await workspaces.of(personId),
      };
    },

    async directory(workspaceId) {
      await membershipOf(database, workspaceId, personId);
      const members = await database.find(tables.ownMembers, { workspace_id: workspaceId });
      const people = await database.find(tables.people, { id: { in: members.map(({ person_id }) => person_id) } });
      const labels = await database.find(tables.ownLabels, { workspace_id: workspaceId });
      return {
        isGuest: false,
        users: people.map(({ id, name, email }) => ({ id, name, email, photo: null })),
        teams: [],
        labels: labels.map(({ id, name, color }) => ({ id, name, color })),
      };
    },

    async projects(workspaceId) {
      const { projects } = await membershipOf(database, workspaceId, personId);
      return [...projects.values()]
        .filter((project) => seesProject(project, personId))
        .map(({ statuses: _statuses, priorities: _priorities, loaded: _loaded, properties: _properties, ...project }) => {
          const { statusField: _statusField, hasEstimate: _hasEstimate, settings: _settings, ...summary } = project;
          return summary;
        });
    },

    async project(projectId) {
      return visibleProject(await projectMembership(database, projectId), projectId);
    },

    async loadProject(projectId) {
      const membership = await projectMembership(database, projectId);
      const project = visibleProject(membership, projectId);
      const cursor = await revisionOf(membership.workspace.id);
      const tasks = await tasksInProject(database, membership.workspace.id, projectId);
      return { project, tasks: await snapshotsOf(database, membership, tasks), cursor: String(cursor) };
    },

    async changes(projectId, cursor) {
      const membership = await projectMembership(database, projectId);
      visibleProject(membership, projectId);
      const since = Number(cursor);
      const newest = await revisionOf(membership.workspace.id);
      if (newest === since) {
        return { kind: 'changes', cursor, projectChanged: false, changedTaskIds: [], deletedTaskIds: [], discussedTaskIds: [] };
      }
      const changed = await database.find(tables.ownTasks, { workspace_id: membership.workspace.id, revision: { above: since } });
      const ids = changed.filter(({ is_deleted }) => is_deleted === 0).map(({ id }) => id);
      const tasks = await findTasks(database, membership.workspace.id, ids);
      const changedTaskIds = tasks
        .filter(({ placements }) => placements.some((placement) => placement.projectId === projectId))
        .map(({ id }) => id);
      const project = await findOne(database, tables.ownProjects, { id: projectId });
      return {
        kind: 'changes',
        cursor: String(newest),
        projectChanged: project !== undefined && project.revision > since,
        changedTaskIds,
        deletedTaskIds: changed.filter(({ is_deleted }) => is_deleted === 1).map(({ id }) => id),
        discussedTaskIds: changedTaskIds,
      };
    },

    taskOrder: async () => null,

    async task(taskId) {
      const { task, membership } = await readableTask(database, personId, taskId);
      const [snapshot] = await snapshotsOf(database, membership, [task]);
      if (!snapshot) {
        throw new ProviderError('notFound', 'There is no such issue');
      }
      return snapshot;
    },

    async taskDetails(taskId) {
      await readableTask(database, personId, taskId);
      const activities = await database.find(tables.ownActivities, { task_id: taskId }, { orderBy: 'created_at' });
      const attachments = await database.find(tables.ownFiles, { task_id: taskId }, { orderBy: 'created_at' });
      const blockedBy = await database.find(tables.ownBlockers, { task_id: taskId });
      const blocking = await database.find(tables.ownBlockers, { blocker_id: taskId });
      return {
        thread: {
          id: taskId,
          activities: activities.map(({ id, kind, author_id, author_name, created_at, body }): Activity => ({
            id,
            kind,
            authorId: author_id,
            authorName: author_name,
            createdAt: new Date(created_at).toISOString(),
            body: JSON.parse(body),
          })),
          attachments: attachments.map(({ id, name, type, created_at }) => ({
            id,
            name,
            isImage: IMAGE_TYPE.test(type),
            createdAt: new Date(created_at).toISOString(),
            url: '',
          })),
          blockedByIds: blockedBy.map(({ blocker_id }) => blocker_id),
          blockingIds: blocking.map(({ task_id }) => task_id),
        },
        children: await subIssues(taskId),
      };
    },

    subIssues,

    async assignedTasks(workspaceId) {
      const membership = await membershipOf(database, workspaceId, personId);
      const assigned = await database.find(tables.ownTasks, { workspace_id: workspaceId, assignee_id: personId, is_deleted: 0 });
      const loose = await database.find(tables.ownTasks, { workspace_id: workspaceId, is_loose: 1 });
      const ids = new Set([...assigned, ...loose].map(({ id }) => id));
      const readable = [];
      for (const task of await findTasks(database, workspaceId, [...ids])) {
        if (await readsTask(database, membership.projects, personId, task)) {
          readable.push(task);
        }
      }
      return snapshotsOf(database, membership, readable);
    },

    async notifications(workspaceId) {
      await membershipOf(database, workspaceId, personId);
      const rows = await database.find(
        tables.ownNotifications,
        { workspace_id: workspaceId, person_id: personId },
        { orderBy: 'created_at', descending: true, limit: MAX_NOTIFICATIONS },
      );
      return rows.map(({ id, task_id, title, kind, summary, actor_id, created_at, is_read }): Notification => ({
        id,
        taskId: task_id,
        title,
        kind,
        summary,
        actorId: actor_id,
        createdAt: new Date(created_at).toISOString(),
        read: is_read === 1,
      }));
    },

    async markNotifications(workspaceId, notificationIds, read) {
      await database.update(
        tables.ownNotifications,
        { workspace_id: workspaceId, person_id: personId, id: { in: notificationIds } },
        { is_read: read ? 1 : 0 },
      );
    },

    async execute(workspaceId, command): Promise<CommandResult> {
      const { removedFileIds = [], ...result } = await inWorkspace(workspaceId, (change) => executeCommand(change, command));
      await files.remove(removedFileIds);
      return result;
    },

    manager: {
      async memberIds(workspaceId) {
        await membershipOf(database, workspaceId, personId);
        return (await database.find(tables.ownMembers, { workspace_id: workspaceId })).map(({ person_id }) => person_id);
      },
      async execute(workspaceId, command) {
        const { removedFileIds, ...result } = await inWorkspace(workspaceId, (change) => executeManagement(change, command));
        await files.remove(removedFileIds);
        return result;
      },
    },

    search: async () => [],

    async attachment(attachmentId) {
      const file = await findOne(database, tables.ownFiles, { id: attachmentId });
      if (!file) {
        return null;
      }
      await readableTask(database, personId, file.task_id);
      return { kind: 'content', name: file.name, type: file.type, content: await files.read(file.id, file.type) };
    },

    async upload(taskId, { name, type, content }) {
      if (content.size > MAX_FILE_BYTES) {
        throw new ProviderError('rejected', `A file can have up to ${MAX_FILE_BYTES / 1_048_576} MB`);
      }
      const { membership } = await readableTask(database, personId, taskId);
      const id = randomUUID();
      await files.write(id, content);
      try {
        await inWorkspace(membership.workspace.id, async ({ queries, revision }) => {
          const { task } = await readableTask(queries, personId, taskId);
          await saveTask(queries, membership.workspace.id, revision, task);
          const row = { id, workspace_id: membership.workspace.id, task_id: taskId, name, type, created_at: Date.now() };
          await queries.insert(tables.ownFiles, row);
        });
      } catch (error) {
        await files.remove([id]);
        throw error;
      }
    },

    async subscribe() {
      throw new ProviderError('rejected', 'The built-in workspaces need no webhooks');
    },
  };
  return connection;
}
