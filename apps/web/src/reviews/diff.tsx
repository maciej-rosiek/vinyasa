import type { ChangedFile, DiffSide, LineComment, PullRequestDetails, ReviewThread } from '@vinyasa/core';
import { Plus } from 'lucide-react';
import { memo, useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from '../ui/button.tsx';
import { Discussion } from './comment-card.tsx';
import type { Act } from './details.ts';
import { addDraft, changeDraft, removeDrafts } from './drafts.ts';
import type { DraftComment } from './drafts.ts';
import { MarkdownBox } from './markdown-box.tsx';
import { hunksOf, placeOf, splitRowsOf } from './patch.ts';
import type { DiffLine, Hunk, LinePlace } from './patch.ts';
import { useHighlighting } from './use-highlighting.ts';

export type DiffLayout = 'unified' | 'split';

export const DIFF_LINE_PX = 20;

const LINE_COLOR: Record<DiffLine['kind'], string> = { context: '', added: 'bg-added-line', removed: 'bg-removed-line' };
const SIGN: Record<DiffLine['kind'], string> = { context: ' ', added: '+', removed: '-' };
const NUMBER = 'w-11 shrink-0 pr-2 text-right text-ink-faint select-none';

export interface FileDiffProps {
  file: ChangedFile;
  details: PullRequestDetails;
  layout: DiffLayout;
  threads: ReviewThread[];
  drafts: DraftComment[];
  act: Act;
}

export const FileDiff = memo(function FileDiff({ file, details, layout, threads, drafts, act }: FileDiffProps) {
  const html = useHighlighting(file);
  const [writingAt, setWritingAt] = useState<string | null>(null);
  const { pullRequest } = details;

  const notesAt = (diffLine: DiffLine): ReactNode => {
    const place = placeOf(diffLine);
    const key = keyOf(place);
    const isHere = ({ line, side }: { line: number | null; side: DiffSide }) =>
      line !== null && line === (side === 'old' ? diffLine.oldLine : diffLine.newLine);
    const own = threads.filter((thread) => isHere(thread) && !thread.isOutdated);
    const ownDrafts = drafts.filter(isHere);
    if (own.length + ownDrafts.length === 0 && writingAt !== key) {
      return null;
    }
    return (
      <div className="flex max-w-190 flex-col gap-2 px-3 py-2 font-sans whitespace-normal">
        {own.map((thread) => (
          <Discussion key={thread.id} thread={thread} details={details} act={act} />
        ))}
        {ownDrafts.map((draft) => (
          <Draft
            key={draft.id}
            draft={draft}
            onChange={(body) => changeDraft(pullRequest, draft.id, body)}
            onRemove={() => removeDrafts(pullRequest, [draft.id])}
          />
        ))}
        {writingAt === key && (
          <NewLineComment
            onClose={() => setWritingAt(null)}
            onAdd={(body) => addDraft(pullRequest, { path: file.path, ...place, body })}
            onSend={(body) => {
              const comments: LineComment[] = [{ path: file.path, ...place, body }];
              void act(
                { type: 'review', verdict: 'comment', body: '', comments, commit: pullRequest.headCommit },
                'The comment was not sent',
              );
            }}
          />
        )}
      </div>
    );
  };
  const parts = { html, notesAt, onWrite: (place: LinePlace) => setWritingAt(keyOf(place)) };
  return (
    <div className="overflow-x-auto font-mono text-mini leading-5">
      <div className="w-fit min-w-full">
        {hunksOf(file).map((hunk) => (
          <div key={`${hunk.lines[0]?.oldLine}/${hunk.lines[0]?.newLine}`}>
            {!startsAtTop(hunk) && (
              <div className="truncate bg-hover px-3 text-ink-faint select-none">{hunk.heading === '' ? '...' : hunk.heading}</div>
            )}
            {layout === 'split' ? <SplitHunk hunk={hunk} {...parts} /> : <UnifiedHunk hunk={hunk} {...parts} />}
          </div>
        ))}
      </div>
    </div>
  );
});

interface HunkProps {
  hunk: Hunk;
  html: ReadonlyMap<DiffLine, string>;
  notesAt(line: DiffLine): ReactNode;
  onWrite(place: LinePlace): void;
}

function UnifiedHunk({ hunk, html, notesAt, onWrite }: HunkProps) {
  return hunk.lines.map((line) => {
    const place = placeOf(line);
    const notes = notesAt(line);
    return (
      <div key={keyOf(place)}>
        <div data-diff-line={line.kind} className={`group/line relative flex ${LINE_COLOR[line.kind]}`}>
          <span className={NUMBER}>{line.oldLine}</span>
          <span className={NUMBER}>{line.newLine}</span>
          <CommentButton place={place} onWrite={onWrite} className="left-19.5" />
          <Code line={line} html={html} />
        </div>
        {notes && <div className="sticky left-0 w-full border-y border-line bg-app">{notes}</div>}
      </div>
    );
  });
}

function SplitHunk({ hunk, html, notesAt, onWrite }: HunkProps) {
  return splitRowsOf(hunk.lines).map(({ left, right }) => {
    const places: [LinePlace | null, LinePlace | null] = [
      left && left.kind === 'removed' ? placeOf(left) : null,
      right ? placeOf(right) : null,
    ];
    const notes = [left?.kind === 'removed' ? notesAt(left) : null, right && notesAt(right)];
    return (
      <div key={places.map((place) => place && keyOf(place)).join('/')}>
        <div className="grid grid-cols-2">
          {[left, right].map((line, index) => {
            const place = places[index];
            return (
              <div
                key={index === 0 ? 'old' : 'new'}
                data-diff-line={line?.kind}
                className={`group/line relative flex min-w-0 ${index === 1 ? 'border-l border-line' : ''} ${line ? LINE_COLOR[line.kind] : 'bg-hover'}`}
              >
                <span className={NUMBER}>{index === 0 ? line?.oldLine : line?.newLine}</span>
                {place && <CommentButton place={place} onWrite={onWrite} className="left-8.5" />}
                {line && <Code line={line} html={html} isWrapped />}
              </div>
            );
          })}
        </div>
        {notes.some(Boolean) && (
          <div className="grid grid-cols-2 border-y border-line bg-app">
            <div className="min-w-0">{notes[0]}</div>
            <div className="min-w-0">{notes[1]}</div>
          </div>
        )}
      </div>
    );
  });
}

function Code({ line, html, isWrapped = false }: { line: DiffLine; html: ReadonlyMap<DiffLine, string>; isWrapped?: boolean }) {
  const highlighted = html.get(line);
  const className = `min-w-0 flex-1 pr-4 ${isWrapped ? 'break-all whitespace-pre-wrap' : 'whitespace-pre'}`;
  return (
    <>
      <span aria-hidden="true" className="w-5 shrink-0 text-center text-ink-faint select-none">
        {SIGN[line.kind]}
      </span>
      {highlighted === undefined ? (
        <code className={className}>{line.text}</code>
      ) : (
        <code className={className} dangerouslySetInnerHTML={{ __html: highlighted }} />
      )}
    </>
  );
}

function CommentButton({ place, onWrite, className }: { place: LinePlace; onWrite(place: LinePlace): void; className: string }) {
  return (
    <button
      type="button"
      aria-label={`Comment on line ${place.line}`}
      onClick={() => onWrite(place)}
      className={`absolute top-0.5 z-10 flex size-4 items-center justify-center rounded bg-accent text-white opacity-0 group-hover/line:opacity-100 focus-visible:opacity-100 ${className}`}
    >
      <Plus size={12} strokeWidth={2.5} />
    </button>
  );
}

function NewLineComment({ onAdd, onSend, onClose }: { onAdd(body: string): void; onSend(body: string): void; onClose(): void }) {
  return (
    <MarkdownBox
      autoFocus
      label="Comment on this line"
      placeholder="Comment on this line..."
      onCancel={onClose}
      onSubmit={(body) => {
        onAdd(body);
        onClose();
      }}
      actions={(text, submit) => (
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={text === ''}
            onClick={() => {
              onSend(text);
              onClose();
            }}
          >
            Comment now
          </Button>
          <Button variant="primary" disabled={text === ''} onClick={submit}>
            Add to review
          </Button>
        </>
      )}
    />
  );
}

function Draft({ draft, onChange, onRemove }: { draft: DraftComment; onChange(body: string): void; onRemove(): void }) {
  const [isEditing, setEditing] = useState(false);
  if (isEditing) {
    return (
      <MarkdownBox
        autoFocus
        label="Edit the draft"
        initial={draft.body}
        onCancel={() => setEditing(false)}
        onSubmit={(body) => {
          onChange(body);
          setEditing(false);
        }}
        actions={(text, submit) => (
          <Button variant="primary" disabled={text === ''} onClick={submit}>
            Save
          </Button>
        )}
      />
    );
  }
  return (
    <div
      role="group"
      aria-label="Draft comment"
      className="rounded-lg border border-dashed border-line-strong bg-panel px-3.5 py-2.5 dark:bg-raised"
    >
      <div className="mb-1 flex items-center gap-2">
        <span className="flex-1 text-mini text-ink-faint">Draft, sent with your review</span>
        <Button variant="ghost" className="h-6" onClick={() => setEditing(true)}>
          Edit
        </Button>
        <Button variant="ghost" className="h-6" onClick={onRemove}>
          Remove
        </Button>
      </div>
      <p className="break-words whitespace-pre-wrap">{draft.body}</p>
    </div>
  );
}

function startsAtTop({ lines: [first] }: Hunk): boolean {
  return first?.oldLine === 1 || first?.newLine === 1;
}

function keyOf({ line, side }: LinePlace): string {
  return `${side} ${line}`;
}
