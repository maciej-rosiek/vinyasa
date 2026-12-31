import { stageOf } from '@vinyasa/core';
import type { PullRequest } from '@vinyasa/core';
import { STAGE_LABEL } from '@vinyasa/lists';
import { useState } from 'react';
import { Link } from 'wouter';
import { useQuery } from '../replica/index.ts';
import { Button } from '../ui/button.tsx';
import { referenceOf, reviewPath } from './address.ts';
import { prefetchDetails } from './details.ts';
import { CheckIcon, StageIcon } from './stage-icon.tsx';

const FIRST_SHOWN = 5;

export function LinkedPullRequests({ taskId }: { taskId: string }) {
  const { own, below } = useQuery(
    ['pullRequest', 'task'],
    (store) => {
      const linked = store.pullRequestsOf(taskId);
      const known = new Set(linked.map(({ id }) => id));
      const ofSubIssues = new Map<string, PullRequest>();
      const collect = (parentId: string, seen: ReadonlySet<string>) => {
        for (const { id } of store.childrenOf(parentId)) {
          if (!seen.has(id)) {
            store.pullRequestsOf(id).forEach((found) => known.has(found.id) || ofSubIssues.set(found.id, found));
            collect(id, new Set([...seen, id]));
          }
        }
      };
      collect(taskId, new Set([taskId]));
      return { own: linked, below: [...ofSubIssues.values()] };
    },
    [taskId],
  );
  const [isComplete, setComplete] = useState(false);
  const all = [...own, ...below];
  if (all.length === 0) {
    return null;
  }
  const shown = isComplete ? all : all.slice(0, FIRST_SHOWN);
  return (
    <section aria-label="Pull requests" className="flex flex-col gap-0.5">
      <h3 className="mb-1 px-2 text-mini font-medium text-ink-faint">
        {all.length === 1 ? 'Pull request' : `Pull requests ${all.length}`}
      </h3>
      {shown.map((pullRequest) => (
        <LinkedPullRequest key={pullRequest.id} pullRequest={pullRequest} />
      ))}
      {shown.length < all.length && (
        <Button variant="ghost" className="self-start px-2!" onClick={() => setComplete(true)}>
          Show {all.length - shown.length} more
        </Button>
      )}
    </section>
  );
}

function LinkedPullRequest({ pullRequest }: { pullRequest: PullRequest }) {
  const { title, checks } = pullRequest;
  const stage = stageOf(pullRequest);
  return (
    <Link
      href={reviewPath(pullRequest)}
      title={title}
      data-pull-request={pullRequest.id}
      onPointerEnter={() => prefetchDetails(pullRequest)}
      onFocus={() => prefetchDetails(pullRequest)}
      className="flex items-start gap-2 rounded-md px-2 py-1.5 hover:bg-active"
    >
      <span className="flex h-5 w-4.5 shrink-0 items-center justify-center">
        <StageIcon stage={stage} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate leading-5">{title}</span>
        <span className="flex items-center gap-1.5 text-mini text-ink-faint">
          <span className="truncate">
            {referenceOf(pullRequest)} · {STAGE_LABEL[stage]}
          </span>
          <span className="flex-1" />
          {checks !== null && <CheckIcon state={checks} />}
        </span>
      </span>
    </Link>
  );
}
