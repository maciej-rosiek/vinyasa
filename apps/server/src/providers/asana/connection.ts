import { POSITION_STEP, richDocument } from '@vinyasa/core';
import type { Activity, Attachment, Notification, NotificationKind, Task, TaskCommand, User } from '@vinyasa/core';
import type {
  Account,
  Directory,
  ProjectChanges,
  ProjectSnapshot,
  ProviderConnection,
  ProviderHost,
  TaskDetails,
  TaskSnapshot,
  UploadedFile,
} from '../port.ts';
import { ProviderError } from '../port.ts';
import { colorOf } from './classification.ts';
import { executeCommand } from './execute.ts';
import { layoutOf, summaryOf } from './layout.ts';
import type { ProjectLayout } from './layout.ts';
import { readAsanaHtml } from './read-rich-text.ts';
import type { AsanaRest } from './rest.ts';
import {
  ATTACHMENT_FIELDS,
  NOTIFICATION_FIELDS,
  PROJECT_FIELDS,
  PROJECT_LAYOUT_FIELDS,
  STORY_FIELDS,
  TASK_FIELDS,
  USER_FIELDS,
  accountSchema,
  attachmentSchema,
  eventsSchema,
  membershipSchema,
  namedSchema,
  notificationSchema,
  projectSchema,
  referenceSchema,
  storySchema,
  tagSchema,
  taskSchema,
  userSchema,
} from './schemas.ts';
import type { AsanaTask } from './schemas.ts';
import { snapshotOf } from './task-mapping.ts';

const DAY_MS = 86_400_000;
const NOTIFICATION_LIMIT = '100';
const SEARCH_LIMIT = '20';
const MAX_MARKED_NOTIFICATIONS = 50;
const IMAGE = /\.(png|jpe?g|gif|webp|svg|avif)$/i;
const SYNC_TOKEN_EXPIRED = 412;

export interface ConnectionOptions {
  rest: AsanaRest;
  host: ProviderHost;
  layouts: Map<string, ProjectLayout>;
  completedHistoryDays: number;
}

export function asanaConnection(options: ConnectionOptions): ProviderConnection {
  const { rest, host, layouts } = options;

  async function fetchLayout(projectId: string): Promise<ProjectLayout> {
    const [project, sections, settings] = await Promise.all([
      rest.get(`/projects/${projectId}`, PROJECT_LAYOUT_FIELDS, projectSchema),
      rest.list(`/projects/${projectId}/sections`, ['name'], namedSchema),
      host.settingsOf(projectId),
    ]);
    const layout = layoutOf(project, sections, settings);
    layouts.set(projectId, layout);
    return layout;
  }

  async function snapshotsOf(tasks: AsanaTask[]): Promise<TaskSnapshot[]> {
    const projectIds = new Set(tasks.flatMap(({ memberships }) => memberships.map(({ project }) => project.gid)));
    const missing = [...projectIds].filter((projectId) => !layouts.has(projectId));
    await Promise.allSettled(missing.map(fetchLayout));
    return tasks.map((task) => snapshotOf(task, layouts));
  }

  async function subIssuesOf(taskId: string): Promise<TaskSnapshot[]> {
    const snapshots = await snapshotsOf(await rest.list(`/tasks/${taskId}/subtasks`, TASK_FIELDS, taskSchema));
    return snapshots.map(({ task, description }, index) => ({
      task: { ...task, childPosition: (index + 1) * POSITION_STEP },
      description,
    }));
  }

  function completedSince(): string {
    return new Date(Date.now() - options.completedHistoryDays * DAY_MS).toISOString();
  }

  async function syncToken(projectId: string): Promise<string> {
    const { json } = await rest.raw('/events', { resource: projectId }, SYNC_TOKEN_EXPIRED);
    return eventsSchema.parse(json).sync;
  }

  return {
    manager: null,

    background: () => asanaConnection({ ...options, rest: rest.onLane('background') }),

    async account(): Promise<Account> {
      const { workspaces, ...user } = await rest.get('/users/me', [...USER_FIELDS, 'workspaces.name'], accountSchema);
      return { user: userOf(user), workspaces: workspaces.map(({ gid, name }) => ({ id: gid, name })) };
    },

    async directory(workspaceId): Promise<Directory> {
      const workspace = { workspace: workspaceId };
      const [memberships, users, teams, tags] = await Promise.all([
        rest.list('/users/me/workspace_memberships', ['workspace', 'is_guest'], membershipSchema),
        rest.list('/users', USER_FIELDS, userSchema, workspace),
        rest.list(`/workspaces/${workspaceId}/teams`, ['name'], namedSchema).catch(emptyWithoutTeams),
        rest.list(`/workspaces/${workspaceId}/tags`, ['name', 'color'], tagSchema),
      ]);
      return {
        isGuest: memberships.some((membership) => membership.workspace.gid === workspaceId && membership.is_guest === true),
        users: users.map(userOf),
        teams: teams.map(({ gid, name }) => ({ id: gid, name })),
        labels: tags.map(({ gid, name, color }) => ({ id: gid, name, color: colorOf(color) })),
      };
    },

    async projects(workspaceId) {
      const projects = await rest.list(`/workspaces/${workspaceId}/projects`, PROJECT_FIELDS, projectSchema, { archived: 'false' });
      return projects.map(summaryOf);
    },

    async project(projectId) {
      return (await fetchLayout(projectId)).project;
    },

    async loadProject(projectId): Promise<ProjectSnapshot> {
      const cursor = await syncToken(projectId);
      const [{ project }, tasks] = await Promise.all([
        fetchLayout(projectId),
        rest.list('/tasks', TASK_FIELDS, taskSchema, { project: projectId, completed_since: completedSince() }),
      ]);
      return { project, cursor, tasks: await snapshotsOf(tasks) };
    },

    async changes(projectId, cursor): Promise<ProjectChanges> {
      const changed = new Set<string>();
      const deleted = new Set<string>();
      const discussed = new Set<string>();
      let projectChanged = false;
      let sync = cursor;
      for (let more = true; more;) {
        const { status, json } = await rest.raw('/events', { resource: projectId, sync }, SYNC_TOKEN_EXPIRED);
        if (status === SYNC_TOKEN_EXPIRED) {
          return { kind: 'expired' };
        }
        const events = eventsSchema.parse(json);
        for (const { action, resource, parent } of events.data) {
          if (resource?.resource_type === 'task') {
            (action === 'deleted' ? deleted : changed).add(resource.gid);
            if (action === 'undeleted') {
              deleted.delete(resource.gid);
            }
          } else if (parent?.resource_type === 'task') {
            discussed.add(parent.gid);
          } else if (resource?.resource_type === 'section' || resource?.resource_type === 'project') {
            projectChanged = true;
          }
        }
        sync = events.sync;
        more = events.has_more === true;
      }
      return {
        kind: 'changes',
        cursor: sync,
        projectChanged,
        changedTaskIds: [...changed.difference(deleted)],
        deletedTaskIds: [...deleted],
        discussedTaskIds: [...discussed.difference(deleted)],
      };
    },

    async taskOrder(projectId, statusId) {
      const layout = layouts.get(projectId) ?? (await fetchLayout(projectId));
      if (layout.statusFieldId !== null || !/^\d+$/.test(statusId)) {
        return null;
      }
      const tasks = await rest.list(`/sections/${statusId}/tasks`, ['gid'], referenceSchema, { completed_since: completedSince() });
      return tasks.map(({ gid }) => gid);
    },

    async task(taskId) {
      const task = await rest.get(`/tasks/${taskId}`, TASK_FIELDS, taskSchema);
      return onlyOne(await snapshotsOf([task]));
    },

    async taskDetails(taskId): Promise<TaskDetails> {
      const [stories, children, attachments, blockedBy, blocking] = await Promise.all([
        rest.list(`/tasks/${taskId}/stories`, STORY_FIELDS, storySchema),
        subIssuesOf(taskId),
        rest.list('/attachments', ATTACHMENT_FIELDS, attachmentSchema, { parent: taskId }),
        rest.list(`/tasks/${taskId}/dependencies`, ['gid'], referenceSchema).catch(emptyWithoutPlan),
        rest.list(`/tasks/${taskId}/dependents`, ['gid'], referenceSchema).catch(emptyWithoutPlan),
      ]);
      return {
        thread: {
          id: taskId,
          activities: stories.map((story): Activity => ({
            id: story.gid,
            kind: story.type === 'comment' ? 'comment' : 'event',
            authorId: story.created_by?.gid ?? null,
            authorName: story.created_by?.name ?? 'Asana',
            createdAt: story.created_at,
            body: story.html_text === '' ? plainEvent(story.text) : readAsanaHtml(story.html_text).body,
          })),
          attachments: attachments.map((attachment): Attachment => ({
            id: attachment.gid,
            name: attachment.name,
            isImage: IMAGE.test(attachment.name),
            createdAt: attachment.created_at,
            url: attachment.permanent_url ?? '',
          })),
          blockedByIds: blockedBy.map(({ gid }) => gid),
          blockingIds: blocking.map(({ gid }) => gid),
        },
        children,
      };
    },

    subIssues: subIssuesOf,

    async assignedTasks(workspaceId) {
      const query = { assignee: 'me', workspace: workspaceId, completed_since: completedSince() };
      return snapshotsOf(await rest.list('/tasks', TASK_FIELDS, taskSchema, query));
    },

    async notifications(workspaceId) {
      const query = { workspace: workspaceId, limit: NOTIFICATION_LIMIT };
      const notifications = await rest.listOnce('/users/me/notifications', NOTIFICATION_FIELDS, notificationSchema, query);
      return notifications.map((notification): Notification => {
        const task = notification.work_objects.find(({ resource_type }) => resource_type === 'task' || resource_type === '');
        const work = task ?? notification.work_objects[0];
        const { kind, summary } = notificationSummary(notification.story_resource_subtype);
        return {
          id: notification.gid,
          taskId: task?.gid ?? null,
          title: work?.name ?? '',
          kind,
          summary,
          actorId: notification.created_by?.gid ?? null,
          createdAt: notification.created_at,
          read: notification.is_read,
        };
      });
    },

    async markNotifications(workspaceId, notificationIds, read) {
      const action = read ? 'markRead' : 'markUnread';
      for (let start = 0; start < notificationIds.length; start += MAX_MARKED_NOTIFICATIONS) {
        const chunk = notificationIds.slice(start, start + MAX_MARKED_NOTIFICATIONS);
        await rest.post(`/users/me/notifications/${action}`, { workspace: workspaceId, notification_gids: chunk });
      }
    },

    async execute(workspaceId: string, command: TaskCommand, task: Task | null, fieldProjectIds: string[]) {
      const layoutFor = async (projectId: string) => layouts.get(projectId) ?? fetchLayout(projectId);
      return executeCommand({ rest, layoutFor, workspaceId, task, fieldProjectIds }, command);
    },

    async search(workspaceId, query) {
      const parameters = { resource_type: 'task', query, count: SEARCH_LIMIT };
      const tasks = await rest.listOnce(`/workspaces/${workspaceId}/typeahead`, ['name'], namedSchema, parameters);
      return tasks.map(({ gid, name }) => ({ id: gid, title: name }));
    },

    async attachment(attachmentId) {
      const attachment = await rest.get(`/attachments/${attachmentId}`, ATTACHMENT_FIELDS, attachmentSchema);
      const url = attachment.download_url ?? attachment.view_url;
      return url === null ? null : { kind: 'link', url };
    },

    async upload(taskId, file: UploadedFile) {
      const form = new FormData();
      form.set('parent', taskId);
      form.set('file', new File([file.content], file.name, { type: file.type }));
      await rest.postForm('/attachments', form);
    },

    async subscribe(projectId, callbackUrl) {
      await rest.post('/webhooks', { resource: projectId, target: callbackUrl });
    },
  };
}

function userOf(user: {
  gid: string;
  name: string;
  email: string | null;
  photo?: { image_60x60: string | null } | null | undefined;
}): User {
  return { id: user.gid, name: user.name, email: user.email, photo: user.photo?.image_60x60 ?? null };
}

function plainEvent(text: string): Activity['body'] {
  return richDocument([{ type: 'paragraph', content: text === '' ? [] : [{ type: 'text', text }] }]);
}

function onlyOne(snapshots: TaskSnapshot[]): TaskSnapshot {
  const [snapshot] = snapshots;
  if (!snapshot) {
    throw new ProviderError('notFound', 'Asana did not return the task');
  }
  return snapshot;
}

function emptyWithoutTeams(error: unknown): [] {
  if (error instanceof ProviderError && (error.failure === 'rejected' || error.failure === 'notFound')) {
    return [];
  }
  throw error;
}

function emptyWithoutPlan(error: unknown): [] {
  if (error instanceof ProviderError && error.failure !== 'unavailable' && error.failure !== 'unauthorized') {
    return [];
  }
  throw error;
}

function notificationSummary(subtype: string): { kind: NotificationKind; summary: string } {
  if (subtype.startsWith('comment')) {
    return { kind: 'comment', summary: 'commented' };
  }
  if (subtype === 'assigned') {
    return { kind: 'assigned', summary: 'assigned this task to you' };
  }
  if (subtype === 'mentioned') {
    return { kind: 'mention', summary: 'mentioned you' };
  }
  if (subtype.startsWith('marked_complete')) {
    return { kind: 'completed', summary: 'completed this task' };
  }
  if (subtype.startsWith('due')) {
    return { kind: 'due', summary: subtype === 'due_today' ? 'is due today' : 'changed the due date' };
  }
  return { kind: 'other', summary: subtype.replaceAll('_', ' ') };
}
