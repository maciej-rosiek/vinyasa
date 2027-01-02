import { isOpenPullRequest } from '@vinyasa/core';
import type { CodeUser, PullRequest } from '@vinyasa/core';
import type { Store } from '../replica/index.ts';
import { useQuery, useReplica } from '../replica/index.ts';
import { useCodeAccount } from './code-account.ts';

const RECENT_MS = 14 * 86_400_000;

export interface ReviewGroup {
  title: string;
  pullRequests: PullRequest[];
}

export function useReviewCount(): number {
  const me = useCodeAccount();
  const { id: userId } = useReplica().session.person;
  return useQuery(['pullRequest', 'reviewRequests'], (store) => (me ? waitingForMe(store, userId, me).length : 0), [me, userId]);
}

export function useReviewGroups(tab: 'mine' | 'all'): ReviewGroup[] {
  const me = useCodeAccount();
  const { id: userId } = useReplica().session.person;
  return useQuery(['pullRequest', 'reviewRequests'], (store) => (me ? groupsOf(store, userId, me, tab) : []), [me, userId, tab]);
}

function waitingForMe(store: Store, userId: string, me: CodeUser): PullRequest[] {
  return (store.get('reviewRequests', userId)?.pullRequestIds ?? [])
    .flatMap((id) => store.get('pullRequest', id) ?? [])
    .filter((pullRequest) => pullRequest.state === 'open' && !isBy(me, pullRequest));
}

function groupsOf(store: Store, userId: string, me: CodeUser, tab: 'mine' | 'all'): ReviewGroup[] {
  const all = store.all('pullRequest');
  const open = all.filter(isOpenPullRequest);
  if (tab === 'all') {
    return [...Map.groupBy(open, ({ repository }) => repository)]
      .toSorted(([left], [right]) => left.localeCompare(right))
      .map(([title, pullRequests]) => groupOf(title, pullRequests));
  }
  const waiting = waitingForMe(store, userId, me);
  const reviewed = open.filter(
    (pullRequest) =>
      !waiting.includes(pullRequest) &&
      !isBy(me, pullRequest) &&
      pullRequest.reviewers.some(({ login, state }) => login === me.login && state !== 'requested'),
  );
  const since = new Date(Date.now() - RECENT_MS).toISOString();
  const finished = all.filter((pullRequest) => isBy(me, pullRequest) && pullRequest.closedAt !== null && pullRequest.closedAt > since);
  return [
    groupOf('Waiting for your review', waiting),
    groupOf(
      'Your pull requests',
      open.filter((pullRequest) => isBy(me, pullRequest)),
    ),
    groupOf('Reviewed by you', reviewed),
    groupOf('Your recently closed', finished),
  ].filter(({ pullRequests }) => pullRequests.length > 0);
}

function groupOf(title: string, pullRequests: PullRequest[]): ReviewGroup {
  return { title, pullRequests: pullRequests.toSorted((left, right) => right.updatedAt.localeCompare(left.updatedAt)) };
}

function isBy({ login }: CodeUser, { author }: PullRequest): boolean {
  return author.login === login;
}
