import type { Notification, NotificationKind } from '@vinyasa/core';
import { timeAgo } from '@vinyasa/lists';
import { AtSign, CheckCheck, CircleCheck, Clock, Inbox, MessageSquare, UserRound } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useLocation } from 'wouter';
import { useQuery, useRecord } from '../replica/index.ts';
import { OpenInProviderOnHover } from '../shell/open-in-provider.tsx';
import { ScreenHeader } from '../shell/screen-header.tsx';
import { useActions } from '../tasks/actions.ts';
import { TaskPage } from '../tasks/task-page.tsx';
import { Avatar } from '../ui/avatar.tsx';
import { Button } from '../ui/button.tsx';
import { StatusIcon } from '../ui/icons.tsx';
import { ResizablePanel, panelSize } from '../ui/resizable-panel.tsx';
import { useScrollMemory } from '../ui/scroll-memory.ts';
import { useShortcuts } from '../ui/shortcuts.ts';

const listSize = panelSize('inbox', { initial: 384, min: 260, max: 720 });

const KIND_ICON: Record<NotificationKind, typeof AtSign> = {
  comment: MessageSquare,
  assigned: UserRound,
  mention: AtSign,
  completed: CircleCheck,
  due: Clock,
  other: Inbox,
};

export function InboxPage({ notificationId }: { notificationId: string | null }) {
  const actions = useActions();
  const [, navigate] = useLocation();
  const notifications = useQuery(
    ['notification'],
    (store) => store.all('notification').toSorted((left, right) => (left.createdAt < right.createdAt ? 1 : -1)),
    [],
  );
  const opened = useRecord('notification', notificationId);
  const listRef = useRef<HTMLDivElement>(null);
  useScrollMemory(listRef, 'inbox');
  const unread = notifications.filter(({ read }) => !read);

  useEffect(() => {
    if (opened && !opened.read) {
      actions.markRead([opened.id], true);
    }
  }, [opened?.id]);

  const go = (step: number) => {
    const index = notifications.findIndex(({ id }) => id === notificationId);
    const next = notifications[index < 0 ? 0 : index + step];
    if (next) {
      navigate(`/inbox/${next.id}`, { replace: true });
      document.querySelector(`[data-notification-id="${CSS.escape(next.id)}"]`)?.scrollIntoView({ block: 'nearest' });
    }
  };
  const keys = {
    j: () => go(1),
    k: () => go(-1),
    arrowdown: () => go(1),
    arrowup: () => go(-1),
    u: () => opened && actions.markRead([opened.id], !opened.read),
  };

  return (
    <div className="flex h-full min-h-0">
      <ResizablePanel
        size={listSize}
        edge="right"
        label="Resize the list of notifications"
        className={`relative flex w-full shrink-0 flex-col border-line md:w-(--panel-width) md:max-w-[60%] md:border-r ${opened ? 'max-md:hidden' : ''}`}
      >
        <ScreenHeader title="Inbox">
          <Button
            variant="ghost"
            disabled={unread.length === 0}
            onClick={() =>
              actions.markRead(
                unread.map(({ id }) => id),
                true,
              )
            }
          >
            <CheckCheck size={14} /> Mark all as read
          </Button>
        </ScreenHeader>
        <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto p-1.5">
          {notifications.length === 0 && <p className="p-6 text-center text-ink-muted">No notifications.</p>}
          {notifications.map((notification) => (
            <NotificationRow
              key={notification.id}
              notification={notification}
              isOpened={notification.id === notificationId}
              onOpen={() => navigate(`/inbox/${notification.id}`)}
            />
          ))}
        </div>
      </ResizablePanel>
      <div className={`flex min-w-0 flex-1 flex-col ${opened ? '' : 'max-md:hidden'}`}>
        {opened?.taskId ? (
          <TaskPage key={opened.taskId} taskId={opened.taskId} isInList={false} />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-ink-faint">
            <Inbox size={40} strokeWidth={1} />
            <p>
              {opened
                ? 'This notification is not about an issue'
                : unread.length === 0
                  ? 'You have read everything'
                  : `${unread.length} unread notifications`}
            </p>
          </div>
        )}
      </div>
      <InboxKeys bindings={keys} />
    </div>
  );
}

function InboxKeys({ bindings }: { bindings: Record<string, () => void> }) {
  useShortcuts(bindings);
  return null;
}

function NotificationRow({ notification, isOpened, onOpen }: { notification: Notification; isOpened: boolean; onOpen(): void }) {
  const { id, title, kind, summary, actorId, createdAt, read, taskId } = notification;
  const actor = useRecord('user', actorId);
  const task = useRecord('task', taskId);
  const KindIcon = KIND_ICON[kind];
  return (
    <div className="group relative">
      <button
        type="button"
        data-notification-id={id}
        aria-current={isOpened ? 'true' : undefined}
        onClick={onOpen}
        className={`flex w-full items-start gap-3 rounded-lg py-2.5 pr-9 pl-3 text-left ${isOpened ? 'bg-active' : 'hover:bg-hover'}`}
      >
        <span className="relative mt-0.5">
          <Avatar user={actor} size={28} />
          <span className="absolute -right-1 -bottom-1 flex size-4 items-center justify-center rounded-full bg-raised text-ink-muted">
            <KindIcon size={10} />
          </span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            {!read && <span className="size-2 shrink-0 rounded-full bg-accent" aria-label="Unread" />}
            <span className={`truncate ${read ? 'text-ink-muted' : 'font-medium'}`}>{task?.title ?? title}</span>
            <span className="flex-1" />
            {task && <StatusIcon kind={task.statusKind} />}
          </span>
          <span className="mt-0.5 flex gap-2 text-ink-faint">
            <span className="min-w-0 flex-1 truncate">{summary}</span>
            <span className="shrink-0 text-mini">{timeAgo(createdAt)}</span>
          </span>
        </span>
      </button>
      <OpenInProviderOnHover kind="task" record={task} className="absolute top-1/2 right-1.5 -translate-y-1/2" />
    </div>
  );
}
