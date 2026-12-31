import type { PullRequest } from '@vinyasa/core';
import { useQuery } from '../replica/index.ts';
import { PullRequestRow } from './pull-request-row.tsx';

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
  if (own.length + below.length === 0) {
    return null;
  }
  return (
    <section className="mt-6" aria-label="Pull requests">
      <h2 className="mb-1 flex items-center gap-2 font-medium">
        Pull requests <span className="font-normal text-ink-faint tabular-nums">{own.length + below.length}</span>
      </h2>
      <div className="-mx-1.5 border-t border-line/60">
        {own.map((pullRequest) => (
          <PullRequestRow key={pullRequest.id} pullRequest={pullRequest} hasIssues={false} />
        ))}
        {below.map((pullRequest) => (
          <PullRequestRow key={pullRequest.id} pullRequest={pullRequest} />
        ))}
      </div>
    </section>
  );
}
