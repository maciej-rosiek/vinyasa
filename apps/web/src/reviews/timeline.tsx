import type { PullRequestDetails, PullRequestEvent, ReviewThread, ReviewVerdict } from '@vinyasa/core';
import { GitCommitHorizontal } from 'lucide-react';
import { Link } from 'wouter';
import { reviewPath } from './address.ts';
import { CodeAvatar } from './code-avatar.tsx';
import { CommentText, Discussion, SendButton, Time } from './comment-card.tsx';
import type { Act } from './details.ts';
import { HtmlView } from './html-view.tsx';
import { MarkdownBox } from './markdown-box.tsx';
import { OpinionIcon } from './stage-icon.tsx';

const VERDICTS = {
  approve: { state: 'approved', text: 'approved these changes' },
  requestChanges: { state: 'changesRequested', text: 'requested changes' },
  comment: { state: 'commented', text: 'reviewed' },
} as const satisfies Record<ReviewVerdict, { state: string; text: string }>;

type Item = { id: string; at: string } & ({ event: PullRequestEvent } | { thread: ReviewThread });

export function Timeline({ details, act }: { details: PullRequestDetails; act: Act }) {
  const { events, threads, pullRequest } = details;
  const items = [
    ...events.map((event): Item => ({ id: event.id, at: event.createdAt, event })),
    ...threads.map((thread): Item => ({ id: thread.id, at: thread.comments[0]?.createdAt ?? '', thread })),
  ].toSorted((left, right) => left.at.localeCompare(right.at));
  return (
    <section className="mt-8 border-t border-line pt-6" aria-label="Activity">
      <h2 className="mb-4 text-body font-semibold">Activity</h2>
      <ol className="flex flex-col gap-3">
        <li className="flex items-center gap-2.5 px-1 text-ink-muted">
          <CodeAvatar user={pullRequest.author} size={16} />
          <span>
            <span className="font-medium text-ink">{pullRequest.author.name}</span> opened the pull request
            <Time instant={pullRequest.createdAt} />
          </span>
        </li>
        {items.map((item) => (
          <li key={item.id}>
            {'event' in item ? (
              <Event event={item.event} details={details} act={act} />
            ) : (
              <>
                <ThreadPlace thread={item.thread} details={details} />
                <Discussion thread={item.thread} details={details} act={act} />
              </>
            )}
          </li>
        ))}
      </ol>
      <div className="mt-4">
        <MarkdownBox
          label="Leave a comment"
          placeholder="Leave a comment, Markdown works..."
          onSubmit={(body) => void act({ type: 'comment', body }, 'The comment was not sent')}
          actions={(text, submit) => <SendButton label="Send comment" isDisabled={text === ''} onClick={submit} />}
        />
      </div>
    </section>
  );
}

function ThreadPlace({ thread, details }: { thread: ReviewThread; details: PullRequestDetails }) {
  const { path, line, isOutdated } = thread;
  return (
    <div className="mb-1 flex min-w-0 items-center gap-2 px-1 text-mini text-ink-faint">
      <Link
        href={`${reviewPath(details.pullRequest, 'changes')}#${encodeURIComponent(path)}`}
        className="truncate font-mono hover:text-accent"
      >
        {path}
        {line === null ? '' : `:${line}`}
      </Link>
      {isOutdated && <span className="shrink-0">Outdated</span>}
    </div>
  );
}

function Event({ event, details, act }: { event: PullRequestEvent; details: PullRequestDetails; act: Act }) {
  if (event.kind === 'comment') {
    return (
      <div className="rounded-lg border border-line-strong/70 bg-panel px-3.5 py-3 dark:bg-hover">
        <CommentText comment={event} of="conversation" details={details} act={act} />
      </div>
    );
  }
  const { author, createdAt, html } = event;
  if (event.kind === 'commit') {
    return (
      <div className="flex items-center gap-2.5 px-1 text-ink-muted">
        <GitCommitHorizontal size={16} className="shrink-0 text-ink-faint" />
        <span className="shrink-0 font-medium text-ink">{author.name}</span>
        <span className="commit min-w-0 truncate">
          <HtmlView html={html} />
        </span>
        <Time instant={createdAt} />
      </div>
    );
  }
  const { state, text } = VERDICTS[event.verdict];
  return (
    <div>
      <div className="flex items-center gap-2.5 px-1 text-ink-muted">
        <CodeAvatar user={author} size={16} />
        <span>
          <span className="font-medium text-ink">{author.name}</span> {text}
          <Time instant={createdAt} />
        </span>
        <OpinionIcon state={state} />
      </div>
      {html !== '' && (
        <div className="compact mt-2 rounded-lg border border-line-strong/70 bg-panel px-3.5 py-3 dark:bg-hover">
          <CommentText hasAuthor={false} comment={event} of="review" details={details} act={act} />
        </div>
      )}
    </div>
  );
}
