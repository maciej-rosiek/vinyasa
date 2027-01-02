import { stageOf } from '@vinyasa/core';
import type { PullRequest, PullRequestDetails, PullRequestState } from '@vinyasa/core';
import { STAGE_LABEL } from '@vinyasa/lists';
import { Copy, Ellipsis, GitPullRequestClosed, GitPullRequestDraft, Pencil } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useLocation } from 'wouter';
import { Notice } from '../lists/task-screen.tsx';
import { useQuery, useReplica } from '../replica/index.ts';
import type { PullRequestAddress } from '../replica/index.ts';
import { BackLink } from '../shell/back-link.tsx';
import { ScreenHeader } from '../shell/screen-header.tsx';
import { IssueWidthButton, useIssueWidthClass } from '../tasks/issue-width.tsx';
import { Button, IconButton } from '../ui/button.tsx';
import { copyText } from '../ui/copy.ts';
import { Menu } from '../ui/menu.tsx';
import type { MenuOption } from '../ui/menu.tsx';
import { useScrollMemory } from '../ui/scroll-memory.ts';
import { useShortcuts } from '../ui/shortcuts.ts';
import { TitleField } from '../ui/title-field.tsx';
import { referenceOf, reviewPath } from './address.ts';
import type { ReviewTab } from './address.ts';
import { Changes } from './changes.tsx';
import { CodeAvatar } from './code-avatar.tsx';
import { EditBox } from './comment-card.tsx';
import { prefetchFiles, useAct, useDetails } from './details.ts';
import type { Act } from './details.ts';
import { HtmlView } from './html-view.tsx';
import { MergeButton } from './merge-button.tsx';
import { ReviewButton } from './review-button.tsx';
import { ReviewProperties } from './review-properties.tsx';
import { StageIcon } from './stage-icon.tsx';
import { Timeline } from './timeline.tsx';
import { preloadHighlighter } from './use-highlighting.ts';

const MERGE_WORDS: Record<PullRequestState, string> = {
  open: 'wants to merge',
  draft: 'wants to merge',
  merged: 'asked to merge',
  closed: 'asked to merge',
};

export function PullRequestPage({ address, tab }: { address: PullRequestAddress; tab: ReviewTab }) {
  const { repository, number } = address;
  const record = useQuery(
    ['pullRequest'],
    (store) => store.all('pullRequest').find((candidate) => candidate.repository === repository && candidate.number === number),
    [repository, number],
  );
  const { data: details, problem } = useDetails(address, record);
  useEffect(() => {
    prefetchFiles({ repository, number });
    preloadHighlighter();
  }, [repository, number]);
  if (details) {
    return <LoadedPage key={details.pullRequest.id} details={details} tab={tab} />;
  }
  return record && problem === null ? (
    <>
      <Header pullRequest={record} />
      <div className="px-10 py-8 text-2xl leading-8 font-semibold tracking-tight">{record.title}</div>
    </>
  ) : (
    <>
      <ScreenHeader title={<BackLink from="review" />} />
      <Notice message={problem ?? 'Opening the pull request...'} />
    </>
  );
}

function Header({ pullRequest, tabs, children }: { pullRequest: PullRequest; tabs?: ReactNode; children?: ReactNode }) {
  const { session } = useReplica();
  return (
    <ScreenHeader
      providerPage={{ url: pullRequest.url, owner: session.codeHost?.name ?? 'the code host' }}
      title={
        <>
          <BackLink from="review" />
          <span title={STAGE_LABEL[stageOf(pullRequest)]} className="flex shrink-0">
            <StageIcon stage={stageOf(pullRequest)} />
          </span>
          <span className="truncate">{referenceOf(pullRequest)}</span>
          <span className="ml-2 shrink-0 max-md:hidden">{tabs}</span>
        </>
      }
    >
      {children}
    </ScreenHeader>
  );
}

function LoadedPage({ details, tab }: { details: PullRequestDetails; tab: ReviewTab }) {
  const { pullRequest } = details;
  const [, navigate] = useLocation();
  const act = useAct(details);
  const show = (next: ReviewTab) => navigate(reviewPath(pullRequest, next), { replace: true });
  useShortcuts({ '1': () => show('overview'), '2': () => show('changes'), escape: () => history.back() });
  const tabs = (
    <span role="tablist" className="flex gap-1">
      <Tab name="Overview" isCurrent={tab === 'overview'} onOpen={() => show('overview')} />
      <Tab name="Changes" count={pullRequest.changedFiles} isCurrent={tab === 'changes'} onOpen={() => show('changes')} />
    </span>
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Header pullRequest={pullRequest} tabs={tabs}>
        {tab === 'overview' && (
          <span className="max-md:hidden">
            <IssueWidthButton />
          </span>
        )}
        <span className="mr-1 flex gap-2">
          <ReviewButton details={details} act={act} />
          <MergeButton details={details} act={act} />
        </span>
        <MoreActions details={details} act={act} />
      </Header>
      <div className="flex h-10 shrink-0 items-center border-b border-line px-3 md:hidden">{tabs}</div>
      {tab === 'changes' ? <Changes details={details} act={act} /> : <Overview details={details} act={act} />}
    </div>
  );
}

function Tab({ name, count, isCurrent, onOpen }: { name: string; count?: number; isCurrent: boolean; onOpen(): void }) {
  return (
    <Button
      variant="ghost"
      role="tab"
      aria-selected={isCurrent}
      aria-pressed={isCurrent}
      className="h-6 rounded-full px-2.5"
      onClick={onOpen}
    >
      {name}
      {count !== undefined && <span className="text-ink-faint tabular-nums">{count}</span>}
    </Button>
  );
}

function MoreActions({ details, act }: { details: PullRequestDetails; act: Act }) {
  const { pullRequest, mayUpdate } = details;
  const [anchor, setAnchor] = useState<Element | null>(null);
  const { state } = pullRequest;
  const options: MenuOption[] = [
    { id: 'copy', label: 'Copy link', icon: <Copy size={14} /> },
    ...(mayUpdate && (state === 'open' || state === 'draft')
      ? [
          { id: 'draft', label: state === 'draft' ? 'Ready for review' : 'Convert to draft', icon: <GitPullRequestDraft size={14} /> },
          { id: 'open', label: 'Close without merging', icon: <GitPullRequestClosed size={14} />, separated: true },
        ]
      : []),
    ...(mayUpdate && state === 'closed' ? [{ id: 'open', label: 'Open again', icon: <GitPullRequestClosed size={14} /> }] : []),
  ];
  const choose = (id: string) => {
    if (id === 'copy') {
      copyText(pullRequest.url, 'Link copied');
    } else if (id === 'draft') {
      void act({ type: 'setDraft', on: state !== 'draft' }, 'The pull request was not changed');
    } else {
      void act({ type: 'setOpen', on: state === 'closed' }, 'The pull request was not changed');
    }
  };
  return (
    <>
      <IconButton label="Pull request actions" onClick={(event) => setAnchor(anchor ? null : event.currentTarget)}>
        <Ellipsis size={16} />
      </IconButton>
      {anchor && (
        <Menu isPlain anchor={anchor} placement="bottom-end" options={options} onChoose={choose} onClose={() => setAnchor(null)} />
      )}
    </>
  );
}

function Overview({ details, act }: { details: PullRequestDetails; act: Act }) {
  const { pullRequest, mayUpdate } = details;
  const widthClass = useIssueWidthClass();
  const pageRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  useScrollMemory(pageRef, `review-page/${pullRequest.id}`);
  useScrollMemory(textRef, `review/${pullRequest.id}`);
  return (
    <div ref={pageRef} className="flex min-h-0 flex-1 flex-col overflow-y-auto md:flex-row md:overflow-hidden">
      <div ref={textRef} className="min-w-0 flex-1 md:overflow-y-auto">
        <article className={`mx-auto px-6 py-8 lg:px-10 ${widthClass}`}>
          {mayUpdate ? (
            <TitleField title={pullRequest.title} onSave={(title) => void act({ type: 'update', title }, 'The title was not saved')} />
          ) : (
            <h2 className="text-2xl leading-8 font-semibold tracking-tight">{pullRequest.title}</h2>
          )}
          <p className="mt-2 leading-6 break-words text-ink-muted">
            <span className="mr-1.5 inline-flex align-[-3px]">
              <CodeAvatar user={pullRequest.author} size={16} />
            </span>
            <span className="font-medium text-ink">{pullRequest.author.name}</span> {MERGE_WORDS[pullRequest.state]}{' '}
            <span className="font-mono text-mini">{pullRequest.branch}</span> into{' '}
            <span className="font-mono text-mini">{pullRequest.baseBranch}</span>
          </p>
          <Description details={details} act={act} />
          <Timeline details={details} act={act} />
        </article>
      </div>
      <ReviewProperties details={details} act={act} />
    </div>
  );
}

function Description({ details, act }: { details: PullRequestDetails; act: Act }) {
  const { html, text, mayUpdate, pullRequest } = details;
  const [isEditing, setEditing] = useState(false);
  if (isEditing) {
    return (
      <div className="mt-5">
        <EditBox
          mayBeEmpty
          label="Description"
          text={text}
          onSave={(body) => void act({ type: 'update', body }, 'The description was not saved')}
          onClose={() => setEditing(false)}
        />
      </div>
    );
  }
  return (
    <div className="group/text relative mt-5 min-h-8">
      {html === '' ? (
        <p className="text-ink-faint">{mayUpdate ? 'No description yet.' : 'No description.'}</p>
      ) : (
        <HtmlView html={html} taskIds={pullRequest.taskIds} />
      )}
      {mayUpdate && (
        <Button variant="ghost" className="mt-2 -ml-2.5" onClick={() => setEditing(true)}>
          <Pencil size={13} /> Edit description
        </Button>
      )}
    </div>
  );
}
