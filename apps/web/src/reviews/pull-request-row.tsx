import { stageOf } from '@vinyasa/core';
import type { PullRequest } from '@vinyasa/core';
import { timeAgo } from '@vinyasa/lists';
import { Link } from 'wouter';
import { useQuery } from '../replica/index.ts';
import { referenceOf, reviewPath } from './address.ts';
import { CodeAvatar } from './code-avatar.tsx';
import { prefetchDetails } from './details.ts';
import { DiffStat } from './file-tree.tsx';
import { CheckIcon, OPINION_LABEL, OpinionIcon, StageIcon } from './stage-icon.tsx';

const MAX_REVIEWERS = 4;

export function PullRequestRow({ pullRequest, hasIssues = true }: { pullRequest: PullRequest; hasIssues?: boolean }) {
  const { title, author, checks, reviewers, taskIds, updatedAt } = pullRequest;
  return (
    <Link
      href={reviewPath(pullRequest)}
      data-pull-request={pullRequest.id}
      onPointerEnter={() => prefetchDetails(pullRequest)}
      onFocus={() => prefetchDetails(pullRequest)}
      className="flex h-11 items-center gap-2.5 border-b border-line/60 px-4 [contain-intrinsic-size:auto_44px] [content-visibility:auto] hover:bg-hover focus-visible:-outline-offset-2"
    >
      <StageIcon stage={stageOf(pullRequest)} />
      <span className="min-w-0 truncate font-medium">{title}</span>
      <span className="shrink-0 text-ink-faint tabular-nums max-md:hidden">{referenceOf(pullRequest)}</span>
      {hasIssues && <IssueKeys taskIds={taskIds} />}
      <span className="flex-1" />
      <span className="flex w-4 shrink-0 justify-center">{checks !== null && <CheckIcon state={checks} />}</span>
      <span className={`flex shrink-0 justify-end max-md:hidden ${hasIssues ? 'w-24' : ''}`}>
        <DiffStat {...pullRequest} />
      </span>
      <span className={`flex shrink-0 items-center justify-end gap-1.5 max-md:hidden ${hasIssues ? 'w-24' : ''}`}>
        {reviewers.slice(0, MAX_REVIEWERS).map((reviewer) => (
          <span key={reviewer.login} title={`${reviewer.name}: ${OPINION_LABEL[reviewer.state]}`} className="relative">
            <CodeAvatar user={reviewer} />
            {reviewer.state !== 'requested' && (
              <span className="absolute -right-1 -bottom-1 rounded-full bg-raised p-px">
                <OpinionIcon state={reviewer.state} size={9} />
              </span>
            )}
          </span>
        ))}
      </span>
      <span title={`Opened by ${author.name}`} className="flex shrink-0 pl-1">
        <CodeAvatar user={author} />
      </span>
      <span title="Last updated" className="w-12 shrink-0 text-right text-mini text-ink-faint">
        {timeAgo(updatedAt)}
      </span>
    </Link>
  );
}

function IssueKeys({ taskIds }: { taskIds: readonly string[] }) {
  const tasks = useQuery(['task'], (store) => taskIds.flatMap((id) => store.get('task', id) ?? []), [taskIds]);
  const [first, ...others] = tasks;
  return first ? (
    <span
      title={tasks.map(({ title }) => title).join('\n')}
      className="max-w-44 min-w-0 truncate rounded-full border border-line-strong px-2 text-mini leading-5 text-ink-muted max-lg:hidden"
    >
      {first.key ?? first.title}
      {others.length > 0 && ` +${others.length}`}
    </span>
  ) : null;
}
