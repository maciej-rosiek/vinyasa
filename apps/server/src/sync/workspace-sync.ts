import type { Project } from '@vinyasa/core';
import { isGone } from '../providers/port.ts';
import type { ProjectSummary } from '../providers/port.ts';
import type { Member } from './member.ts';
import { WORKSPACE_SCOPE, projectScope, userScope } from './scopes.ts';
import { removeTasks, setTaskScopes, writeTasks } from './task-writer.ts';

const MAX_REFRESHED_LEFTOVERS = 20;

async function readWorkspace<T>({ replica, userId }: Member, read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    if (isGone(error)) {
      await replica.change((draft) => draft.setGrants(userId, new Set()));
    }
    throw error;
  }
}

export async function syncDirectory(member: Member): Promise<void> {
  const { replica, connection, workspaceId, userId } = member;
  const directory = await readWorkspace(member, () => connection.background().directory(workspaceId));
  const scope = directory.isGuest ? userScope(userId) : WORKSPACE_SCOPE;
  await replica.change(async (draft) => {
    const grants = new Set(await draft.grantsOf(userId)).add(userScope(userId));
    if (directory.isGuest) {
      grants.delete(WORKSPACE_SCOPE);
    } else {
      grants.add(WORKSPACE_SCOPE);
    }
    await draft.setGrants(userId, grants);
    await draft.replaceScope(scope, 'user', directory.users);
    await draft.replaceScope(scope, 'team', directory.teams);
    await draft.replaceScope(scope, 'label', directory.labels);
  });
}

export async function syncProjectList(member: Member): Promise<ProjectSummary[]> {
  const { replica, connection, workspaceId, userId } = member;
  const projects = await readWorkspace(member, () => connection.background().projects(workspaceId));
  await replica.change(async (draft) => {
    const own = [...(await draft.grantsOf(userId))].filter((scope) => !scope.startsWith(projectScope('')));
    await draft.setGrants(userId, new Set([...own, userScope(userId), ...projects.map(({ id }) => projectScope(id))]));
    await draft.prefetch(projects.map(({ id }) => ({ kind: 'project', id })));
    for (const summary of projects) {
      await draft.setScopes('project', summary.id, new Set([projectScope(summary.id)]));
      await draft.put('project', { ...((await draft.read('project', summary.id)) ?? unloadedProject(summary)), ...summary });
    }
  });
  return projects;
}

function unloadedProject(summary: ProjectSummary): Project {
  return { ...summary, statuses: [], properties: [], statusField: null, priorities: [], hasEstimate: false, settings: [], loaded: false };
}

export async function syncAssignedTasks(member: Member): Promise<string[]> {
  const { replica, connection, workspaceId, userId } = member;
  const background = connection.background();
  const snapshots = await background.assignedTasks(workspaceId);
  const assigned = new Set(snapshots.map(({ task }) => task.id));
  const leftovers = await replica.change(async (draft) => {
    await writeTasks(draft, snapshots, { userId });
    const personal = (await draft.idsIn(userScope(userId), 'task')).filter((taskId) => !assigned.has(taskId));
    await draft.prefetch(personal.map((id) => ({ kind: 'task', id })));
    const formerlyAssigned: string[] = [];
    for (const taskId of personal) {
      if ((await draft.read('task', taskId))?.assigneeId === userId) {
        formerlyAssigned.push(taskId);
      }
    }
    return formerlyAssigned.slice(0, MAX_REFRESHED_LEFTOVERS);
  });
  await Promise.all(leftovers.map((taskId) => refreshTask(member, taskId, true)));
  return [...new Set(snapshots.flatMap(({ task }) => task.placements.map(({ projectId }) => projectId)))];
}

export async function syncNotifications({ replica, connection, workspaceId, userId }: Member): Promise<void> {
  const notifications = await connection.background().notifications(workspaceId);
  await replica.change((draft) => draft.replaceScope(userScope(userId), 'notification', notifications));
}

export async function refreshTask(member: Member, taskId: string, inBackground: boolean): Promise<void> {
  const connection = inBackground ? member.connection.background() : member.connection;
  try {
    const snapshot = await connection.task(taskId);
    await member.replica.change((draft) => writeTasks(draft, [snapshot], { userId: member.userId }));
  } catch (error) {
    if (!isGone(error)) {
      throw error;
    }
    await forgetTasks(member, [taskId]);
  }
}

export async function forgetTasks(member: Member, taskIds: string[]): Promise<void> {
  const { replica, userId } = member;
  await refreshGrants(member);
  await replica.change(async (draft) => {
    const authority = await draft.grantsOf(userId);
    for (const taskId of taskIds) {
      const hiddenScopes = (await draft.scopesOf('task', taskId)).difference(authority);
      if (hiddenScopes.size === 0) {
        await removeTasks(draft, [taskId]);
      } else {
        await setTaskScopes(draft, taskId, hiddenScopes, authority);
      }
    }
  });
}

async function refreshGrants(member: Member): Promise<void> {
  try {
    await syncProjectList(member);
  } catch (error) {
    if (!isGone(error)) {
      throw error;
    }
  }
}

export async function loadSubIssues({ replica, connection, userId }: Member, parentId: string): Promise<string[]> {
  try {
    const children = await connection.background().subIssues(parentId);
    await replica.change((draft) => writeTasks(draft, children, { userId, position: () => null }));
    return children.map(({ task }) => task.id);
  } catch (error) {
    if (!isGone(error)) {
      throw error;
    }
    return [];
  }
}

export async function refreshTaskDetails({ replica, connection, userId }: Member, taskId: string, inBackground: boolean): Promise<void> {
  const details = await (inBackground ? connection.background() : connection).taskDetails(taskId);
  await replica.change(async (draft) => {
    await writeTasks(draft, details.children, { userId, position: () => null });
    await draft.setScopes('thread', taskId, await draft.scopesOf('task', taskId));
    await draft.put('thread', details.thread);
  });
}
