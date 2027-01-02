import { EMPTY_DOCUMENT, isEmptyDocument, isTemporaryId, textOf } from '@vinyasa/core';
import type { Activity, RichNode, Task } from '@vinyasa/core';
import { exactDate, timeAgo } from '@vinyasa/lists';
import { ArrowUp, Bell, BellOff, Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useRecord, useStore } from '../replica/index.ts';
import { RichTextEditor, RichTextView } from '../rich-text/index.tsx';
import { Avatar } from '../ui/avatar.tsx';
import { Button, IconButton } from '../ui/button.tsx';
import { useActions } from './actions.ts';

export function ActivityFeed({ task }: { task: Task }) {
  const actions = useActions();
  const store = useStore();
  const thread = useRecord('thread', task.id);
  const creator = useRecord('user', task.creatorId);
  const userId = store.userIdIn(store.workspaceOf('task', task.id));
  const isSubscribed = task.subscriberIds.includes(userId);
  return (
    <section className="mt-8 border-t border-line pt-6" aria-label="Activity">
      <div className="mb-4 flex items-center">
        <h2 className="flex-1 text-body font-semibold">Activity</h2>
        <Button variant="ghost" onClick={() => actions.setSubscriber(task.id, userId, !isSubscribed)}>
          {isSubscribed ? <BellOff size={13} /> : <Bell size={13} />}
          {isSubscribed ? 'Unsubscribe' : 'Subscribe'}
        </Button>
      </div>
      <ol className="flex flex-col gap-3">
        <li className="flex items-center gap-2.5 px-1 text-ink-muted">
          <Avatar user={creator} size={16} />
          <span>
            <span className="font-medium text-ink">{creator?.name ?? 'Someone'}</span> created the issue
            <Time instant={task.createdAt} />
          </span>
        </li>
        {(thread?.activities ?? []).map((activity) => (
          <li key={activity.id}>
            {activity.kind === 'comment' ? <Comment taskId={task.id} activity={activity} /> : <Event activity={activity} />}
          </li>
        ))}
      </ol>
      <NewComment taskId={task.id} />
    </section>
  );
}

function Time({ instant }: { instant: string }) {
  return (
    <time dateTime={instant} title={exactDate(instant)} className="ml-1.5 text-ink-faint">
      {timeAgo(instant)}
    </time>
  );
}

function Event({ activity }: { activity: Activity }) {
  const author = useRecord('user', activity.authorId);
  const text = textOf(activity.body);
  const name = author?.name ?? activity.authorName;
  return (
    <div className="flex items-start gap-2.5 px-1 text-ink-muted">
      <Avatar user={author} size={16} />
      <span className="min-w-0">
        <span className="font-medium text-ink">{name}</span> {text.startsWith(name) ? text.slice(name.length).trimStart() : text}
        <Time instant={activity.createdAt} />
      </span>
    </div>
  );
}

function Comment({ taskId, activity }: { taskId: string; activity: Activity }) {
  const actions = useActions();
  const store = useStore();
  const author = useRecord('user', activity.authorId);
  const [draft, setDraft] = useState<RichNode | null>(null);
  const isOwn = activity.authorId !== null && store.userIds.has(activity.authorId) && !isTemporaryId(activity.id);
  const save = () => {
    if (draft && !isEmptyDocument(draft)) {
      actions.editComment(taskId, activity.id, draft);
    }
    setDraft(null);
  };
  return (
    <article className="group compact rounded-lg border border-line-strong/70 bg-panel px-3.5 py-3 dark:bg-hover">
      <header className="mb-1.5 flex h-6 items-center gap-2">
        <Avatar user={author} />
        <span className="font-medium">{author?.name ?? activity.authorName}</span>
        <Time instant={activity.createdAt} />
        <span className="flex-1" />
        {isOwn && draft === null && (
          <span className="flex opacity-0 group-focus-within:opacity-100 group-hover:opacity-100">
            <IconButton label="Edit comment" className="size-6" onClick={() => setDraft(activity.body)}>
              <Pencil size={13} />
            </IconButton>
            <IconButton label="Delete comment" className="size-6" onClick={() => actions.deleteComment(taskId, activity.id)}>
              <Trash2 size={13} />
            </IconButton>
          </span>
        )}
      </header>
      {draft === null ? (
        <RichTextView body={activity.body} />
      ) : (
        <>
          <RichTextEditor
            autoFocus
            label="Edit comment"
            workspace={store.workspaceOf('task', taskId)}
            body={activity.body}
            onChange={setDraft}
            onSubmit={save}
          />
          <div className="mt-2 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setDraft(null)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={save}>
              Save
            </Button>
          </div>
        </>
      )}
    </article>
  );
}

function NewComment({ taskId }: { taskId: string }) {
  const actions = useActions();
  const store = useStore();
  const [draft, setDraft] = useState<RichNode>(EMPTY_DOCUMENT);
  const [round, setRound] = useState(0);
  const isEmpty = isEmptyDocument(draft);
  const send = () => {
    if (!isEmpty) {
      actions.comment(taskId, draft);
      setDraft(EMPTY_DOCUMENT);
      setRound(round + 1);
    }
  };
  return (
    <div className="compact mt-4 rounded-lg border border-line-strong bg-panel px-3.5 py-3 focus-within:border-ink-faint dark:bg-hover">
      <RichTextEditor
        key={round}
        autoFocus={round > 0}
        label="Leave a comment"
        workspace={store.workspaceOf('task', taskId)}
        placeholder="Leave a comment..."
        body={EMPTY_DOCUMENT}
        onChange={setDraft}
        onSubmit={send}
      />
      <div className="mt-2 flex justify-end">
        <button
          type="button"
          aria-label="Send comment"
          title="Send comment (Ctrl Enter)"
          disabled={isEmpty}
          onClick={send}
          className="flex size-7 items-center justify-center rounded-full border border-line-strong text-ink-muted enabled:border-accent enabled:bg-accent enabled:text-white disabled:opacity-60"
        >
          <ArrowUp size={14} />
        </button>
      </div>
    </div>
  );
}
