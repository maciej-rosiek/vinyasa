import { mentionedUserIds, plainDocument } from '@vinyasa/core';
import type { NotificationKind, RichNode } from '@vinyasa/core';
import { randomUUID } from 'node:crypto';
import { findOne, tables } from '../../storage/index.ts';
import type { Queries } from '../../storage/index.ts';
import { readsTask } from './membership.ts';
import type { Membership } from './membership.ts';
import type { StoredTask } from './stored-tasks.ts';

const SUMMARIES = {
  assigned: 'assigned this issue to you',
  mention: 'mentioned you',
  comment: 'commented',
  completed: 'completed this issue',
} as const satisfies Partial<Record<NotificationKind, string>>;

type OwnNotificationKind = keyof typeof SUMMARIES;

export async function recordActivity(
  queries: Queries,
  { workspace, personId }: Membership,
  activity: { id: string; taskId: string; kind: 'comment' | 'event'; body: RichNode },
): Promise<void> {
  await queries.insert(tables.ownActivities, {
    id: activity.id,
    workspace_id: workspace.id,
    task_id: activity.taskId,
    kind: activity.kind,
    author_id: personId,
    author_name: (await findOne(queries, tables.people, { id: personId }))?.name ?? '',
    created_at: Date.now(),
    body: JSON.stringify(activity.body),
  });
}

export function recordEvent(queries: Queries, membership: Membership, taskId: string, text: string): Promise<void> {
  return recordActivity(queries, membership, { id: randomUUID(), taskId, kind: 'event', body: plainDocument(text) });
}

export async function notify(
  queries: Queries,
  membership: Membership,
  task: StoredTask,
  kind: OwnNotificationKind,
  personIds: readonly string[],
): Promise<string[]> {
  const { workspace, personId: actorId, projects } = membership;
  const members = await queries.find(tables.ownMembers, { workspace_id: workspace.id, person_id: { in: personIds } });
  const notified: string[] = [];
  for (const { person_id: personId } of members) {
    if (personId !== actorId && (await readsTask(queries, projects, personId, task))) {
      notified.push(personId);
      await queries.insert(tables.ownNotifications, {
        id: randomUUID(),
        workspace_id: workspace.id,
        person_id: personId,
        task_id: task.id,
        title: task.title,
        kind,
        summary: SUMMARIES[kind],
        actor_id: actorId,
        created_at: Date.now(),
        is_read: 0,
      });
    }
  }
  return notified;
}

export async function announceComment(queries: Queries, membership: Membership, task: StoredTask, body: RichNode): Promise<string[]> {
  const mentioned = mentionedUserIds(body);
  const others = task.subscriberIds.filter((id) => !mentioned.includes(id));
  return [
    ...(await notify(queries, membership, task, 'mention', mentioned)),
    ...(await notify(queries, membership, task, 'comment', others)),
  ];
}
