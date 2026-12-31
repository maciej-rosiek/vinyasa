import type { PullRequestDetails, ReviewVerdict } from '@vinyasa/core';
import { useState } from 'react';
import { Button } from '../ui/button.tsx';
import { Popover } from '../ui/popover.tsx';
import type { Act } from './details.ts';
import { removeDrafts, useDrafts } from './drafts.ts';
import { MarkdownBox } from './markdown-box.tsx';

const VERDICTS: { value: ReviewVerdict; label: string; detail: string }[] = [
  { value: 'comment', label: 'Comment', detail: 'Feedback without a decision' },
  { value: 'approve', label: 'Approve', detail: 'It can be merged' },
  { value: 'requestChanges', label: 'Request changes', detail: 'Something must change first' },
];

export function ReviewButton({ details, act }: { details: PullRequestDetails; act: Act }) {
  const { pullRequest, isOwn } = details;
  const drafts = useDrafts(pullRequest);
  const [anchor, setAnchor] = useState<Element | null>(null);
  const [verdict, setVerdict] = useState<ReviewVerdict>(isOwn ? 'comment' : 'approve');
  const isDone = pullRequest.state === 'merged' || pullRequest.state === 'closed';
  if (isDone || (isOwn && drafts.length === 0)) {
    return null;
  }

  async function send(body: string): Promise<void> {
    setAnchor(null);
    const comments = drafts.map(({ path, line, side, body: text }) => ({ path, line, side, body: text }));
    const isSent = await act({ type: 'review', verdict, body, comments, commit: pullRequest.headCommit }, 'The review was not sent');
    if (isSent) {
      removeDrafts(
        pullRequest,
        drafts.map(({ id }) => id),
      );
    }
  }

  return (
    <>
      <Button data-popover={anchor ? '' : undefined} onClick={(event) => setAnchor(anchor ? null : event.currentTarget)}>
        {isOwn ? 'Send comments' : 'Review'}
        {drafts.length > 0 && (
          <span className="rounded-full bg-accent px-1.5 text-micro text-accent-ink tabular-nums">{drafts.length}</span>
        )}
      </Button>
      {anchor && (
        <Popover
          anchor={anchor}
          placement="bottom-end"
          takesFocus
          onClose={() => setAnchor(null)}
          className="w-104 max-w-[calc(100vw-1rem)]"
        >
          <div role="dialog" aria-label="Your review" className="flex flex-col gap-3 p-3">
            <MarkdownBox
              autoFocus
              minRows={3}
              label="Review comment"
              placeholder={verdict === 'requestChanges' ? 'What must change?' : 'Leave a comment...'}
              onCancel={() => setAnchor(null)}
              onSubmit={(text) => void send(text)}
              actions={(text, submit) => {
                const needsText = text === '' && drafts.length === 0 && verdict !== 'approve';
                return (
                  <>
                    <span className="flex-1 text-mini text-ink-faint">
                      {drafts.length > 0 && `With ${drafts.length} line ${drafts.length === 1 ? 'comment' : 'comments'}`}
                    </span>
                    <Button variant="primary" disabled={needsText || (verdict === 'requestChanges' && text === '')} onClick={submit}>
                      Send review
                    </Button>
                  </>
                );
              }}
            />
            {!isOwn && (
              <div role="radiogroup" aria-label="Decision" className="flex flex-col">
                {VERDICTS.map(({ value, label, detail }) => (
                  <label key={value} className="flex h-8 items-center gap-2.5 rounded-md px-2 hover:bg-hover">
                    <input
                      type="radio"
                      name="verdict"
                      checked={verdict === value}
                      onChange={() => setVerdict(value)}
                      className="accent-(--accent)"
                    />
                    <span className="font-medium">{label}</span>
                    <span className="text-ink-faint">{detail}</span>
                  </label>
                ))}
              </div>
            )}
          </div>
        </Popover>
      )}
    </>
  );
}
