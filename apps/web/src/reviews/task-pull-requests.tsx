import { isOpenPullRequest, stageOf } from '@vinyasa/core';
import type { PullRequest } from '@vinyasa/core';
import { STAGE_LABEL } from '@vinyasa/lists';
import { useState } from 'react';
import type { MouseEvent } from 'react';
import { useLocation } from 'wouter';
import { usePullRequestsOf } from '../replica/index.ts';
import { Menu } from '../ui/menu.tsx';
import { referenceOf, reviewPath } from './address.ts';
import { prefetchDetails } from './details.ts';
import { StageIcon, checksLabel } from './stage-icon.tsx';

export function TaskPullRequests({ taskId }: { taskId: string }) {
  const pullRequests = usePullRequestsOf(taskId);
  const [first] = pullRequests;
  return first ? <PullRequestChip first={first} all={pullRequests} /> : null;
}

function PullRequestChip({ first, all }: { first: PullRequest; all: readonly PullRequest[] }) {
  const [, navigate] = useLocation();
  const [anchor, setAnchor] = useState<Element | null>(null);
  const isSingle = all.length === 1;
  const hasFailed = all.some((pullRequest) => isOpenPullRequest(pullRequest) && pullRequest.checks === 'failing');
  const label = isSingle ? describe(first) : `${all.length} pull requests`;

  const open = (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    if (isSingle && (event.metaKey || event.ctrlKey)) {
      window.open(reviewPath(first), '_blank');
    } else if (isSingle) {
      navigate(reviewPath(first));
    } else {
      setAnchor(anchor ? null : event.currentTarget);
    }
  };

  return (
    <span className="contents" onClick={(event) => event.stopPropagation()} onContextMenu={(event) => event.stopPropagation()}>
      <button
        type="button"
        tabIndex={-1}
        aria-label={label}
        title={label}
        data-popover={anchor ? '' : undefined}
        onClick={open}
        onPointerDown={(event) => event.stopPropagation()}
        onPointerEnter={() => prefetchDetails(first)}
        className="inline-flex h-5.5 shrink-0 items-center gap-1 rounded-full border border-line-strong px-2 text-mini whitespace-nowrap text-ink-muted tabular-nums hover:bg-active hover:text-ink"
      >
        <StageIcon stage={stageOf(first)} size={12} />
        {isSingle ? `#${first.number}` : all.length}
        {hasFailed && <span className="size-1.5 rounded-full bg-danger" />}
      </button>
      {anchor && (
        <Menu
          anchor={anchor}
          placement="bottom-end"
          placeholder="Open a pull request..."
          isPlain
          options={all.map((pullRequest) => ({
            id: pullRequest.id,
            label: pullRequest.title,
            detail: `${referenceOf(pullRequest)} · ${STAGE_LABEL[stageOf(pullRequest)]}`,
            icon: <StageIcon stage={stageOf(pullRequest)} />,
          }))}
          onChoose={(id) => {
            const chosen = all.find((pullRequest) => pullRequest.id === id);
            if (chosen) {
              navigate(reviewPath(chosen));
            }
          }}
          onClose={() => setAnchor(null)}
        />
      )}
    </span>
  );
}

function describe(pullRequest: PullRequest): string {
  const { title, checks } = pullRequest;
  const facts = [referenceOf(pullRequest), STAGE_LABEL[stageOf(pullRequest)], ...(checks === null ? [] : [checksLabel(checks)])];
  return `Pull request ${facts.join(', ')}: ${title}`;
}
