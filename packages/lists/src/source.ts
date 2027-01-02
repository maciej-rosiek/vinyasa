import { projectIdOfSource, projectSource } from '@vinyasa/core';
import type { Task } from '@vinyasa/core';
import { PERSONAL_DISPLAY, PROJECT_DISPLAY } from './display.ts';
import type { Display } from './display.ts';
import type { Records } from './records.ts';

export type PersonalTab = 'assigned' | 'created' | 'subscribed';

export type TaskSource = { kind: 'project'; projectId: string } | { kind: 'mine'; tab: PersonalTab } | { kind: 'all' };

export function sourceKey(source: TaskSource): string {
  switch (source.kind) {
    case 'project':
      return projectSource(source.projectId);
    case 'mine':
      return `mine:${source.tab}`;
    case 'all':
      return 'all';
  }
}

export function sourceFrom(key: string): TaskSource {
  const projectId = projectIdOfSource(key);
  if (projectId !== null) {
    return { kind: 'project', projectId };
  }
  const [kind, value] = key.split(':');
  if (kind === 'mine') {
    return { kind: 'mine', tab: value === 'created' || value === 'subscribed' ? value : 'assigned' };
  }
  return { kind: 'all' };
}

export function tasksFrom(records: Records, source: TaskSource, userIds: ReadonlySet<string>): Task[] {
  if (source.kind === 'project') {
    return records.tasksIn(source.projectId);
  }
  const tasks = records.all('task');
  if (source.kind === 'all') {
    return tasks;
  }
  switch (source.tab) {
    case 'assigned':
      return tasks.filter(({ assigneeId }) => assigneeId !== null && userIds.has(assigneeId));
    case 'created':
      return tasks.filter(({ creatorId }) => creatorId !== null && userIds.has(creatorId));
    case 'subscribed':
      return tasks.filter(({ subscriberIds }) => subscriberIds.some((id) => userIds.has(id)));
  }
}

export function defaultDisplayOf(source: TaskSource): Display {
  return source.kind === 'project' ? PROJECT_DISPLAY : PERSONAL_DISPLAY;
}
