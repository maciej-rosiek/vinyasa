import type { CodeComment, PullRequestAction, PullRequestDetails, ReviewThread } from '@vinyasa/core';
import { exactDate, timeAgo } from '@vinyasa/lists';
import { ArrowUp, Check, ChevronRight, Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button, IconButton } from '../ui/button.tsx';
import { CodeAvatar } from './code-avatar.tsx';
import type { Act } from './details.ts';
import { HtmlView } from './html-view.tsx';
import { MarkdownBox } from './markdown-box.tsx';

export function Time({ instant }: { instant: string }) {
  return (
    <time dateTime={instant} title={exactDate(instant)} className="ml-1.5 shrink-0 text-ink-faint">
      {timeAgo(instant)}
    </time>
  );
}

type CommentPlace = Extract<PullRequestAction, { type: 'editComment' }>['of'];

export interface CommentTextProps {
  comment: CodeComment;
  of: CommentPlace;
  details: PullRequestDetails;
  act: Act;
  hasAuthor?: boolean;
}

export function CommentText({ comment, of, details, act, hasAuthor = true }: CommentTextProps) {
  const [isEditing, setEditing] = useState(false);
  const { id: commentId, author, createdAt, html, text, mayEdit, mayDelete } = comment;
  return (
    <article className="group/comment compact">
      <header className={`flex h-6 items-center gap-2 ${hasAuthor ? 'mb-1' : 'float-right'}`}>
        {hasAuthor && (
          <>
            <CodeAvatar user={author} />
            <span className="font-medium">{author.name}</span>
            <Time instant={createdAt} />
            <span className="flex-1" />
          </>
        )}
        {!isEditing && (
          <span className="flex opacity-0 group-focus-within/comment:opacity-100 group-hover/comment:opacity-100">
            {mayEdit && (
              <IconButton label="Edit comment" className="size-6" onClick={() => setEditing(true)}>
                <Pencil size={13} />
              </IconButton>
            )}
            {mayDelete && of !== 'review' && (
              <IconButton
                label="Delete comment"
                className="size-6"
                onClick={() => void act({ type: 'deleteComment', commentId, of }, 'The comment was not deleted')}
              >
                <Trash2 size={13} />
              </IconButton>
            )}
          </span>
        )}
      </header>
      {isEditing ? (
        <EditBox
          label="Edit comment"
          text={text}
          onSave={(body) => void act({ type: 'editComment', commentId, of, body }, 'The comment was not saved')}
          onClose={() => setEditing(false)}
        />
      ) : (
        <HtmlView html={html} taskIds={details.pullRequest.taskIds} />
      )}
    </article>
  );
}

export function EditBox(props: { label: string; text: string; mayBeEmpty?: boolean; onSave(text: string): void; onClose(): void }) {
  const { label, text: initial, mayBeEmpty = false, onSave, onClose } = props;
  return (
    <MarkdownBox
      autoFocus
      label={label}
      initial={initial}
      onCancel={onClose}
      onSubmit={(text) => {
        if (text !== initial.trim()) {
          onSave(text);
        }
        onClose();
      }}
      actions={(text, submit) => (
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={text === '' && !mayBeEmpty} onClick={submit}>
            Save
          </Button>
        </>
      )}
    />
  );
}

export function SendButton({ label, isDisabled, onClick }: { label: string; isDisabled: boolean; onClick(): void }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={`${label} (Ctrl Enter)`}
      disabled={isDisabled}
      onClick={onClick}
      className="flex size-7 items-center justify-center rounded-full border border-line-strong text-ink-muted enabled:border-accent enabled:bg-accent enabled:text-white disabled:opacity-60"
    >
      <ArrowUp size={14} />
    </button>
  );
}

export function Discussion({ thread, details, act }: { thread: ReviewThread; details: PullRequestDetails; act: Act }) {
  const [isOpen, setOpen] = useState(!thread.isResolved);
  const [isReplying, setReplying] = useState(false);
  const isSaved = !thread.id.startsWith('new-');
  const [first] = thread.comments;
  if (!first) {
    return null;
  }
  if (!isOpen) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full items-center gap-2 rounded-lg border border-line-strong/70 px-3.5 py-2 text-left text-ink-muted hover:bg-hover"
      >
        <Check size={13} className="text-added" />
        <span className="min-w-0 flex-1 truncate">Resolved, started by {first.author.name}</span>
        <ChevronRight size={13} />
      </button>
    );
  }
  return (
    <div
      role="group"
      aria-label={`Discussion of ${first.author.name}`}
      className="rounded-lg border border-line-strong/70 bg-panel dark:bg-raised"
    >
      <div className="flex flex-col gap-3 px-3.5 py-3">
        {thread.comments.map((comment) => (
          <CommentText key={comment.id} comment={comment} of="thread" details={details} act={act} />
        ))}
      </div>
      {isReplying ? (
        <div className="px-2 pb-2">
          <MarkdownBox
            autoFocus
            minRows={1}
            label="Reply"
            placeholder="Reply..."
            onCancel={() => setReplying(false)}
            onSubmit={(body) => {
              setReplying(false);
              void act({ type: 'reply', threadId: thread.id, body }, 'The reply was not sent');
            }}
            actions={(text, submit) => <SendButton label="Send reply" isDisabled={text === ''} onClick={submit} />}
          />
        </div>
      ) : (
        isSaved && (
          <div className="flex gap-1 border-t border-line px-2 py-1.5">
            <Button variant="ghost" onClick={() => setReplying(true)}>
              Reply
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setOpen(thread.isResolved);
                void act({ type: 'resolveThread', threadId: thread.id, on: !thread.isResolved }, 'The discussion was not changed');
              }}
            >
              {thread.isResolved ? 'Open again' : 'Resolve'}
            </Button>
          </div>
        )
      )}
    </div>
  );
}
