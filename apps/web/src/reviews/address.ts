import type { PullRequestAddress } from '../replica/index.ts';

export type ReviewTab = 'overview' | 'changes';

export function reviewPath({ repository, number }: PullRequestAddress, tab: ReviewTab = 'overview'): string {
  return `/review/${repository}/${number}${tab === 'overview' ? '' : `/${tab}`}`;
}

export function referenceOf({ repository, number }: PullRequestAddress): string {
  return `${repository.split('/')[1] ?? repository}#${number}`;
}

export function addressIn(path: string): PullRequestAddress | null {
  const [, page, owner, name, number] = path.split('/');
  return page === 'review' && owner && name && number ? { repository: `${owner}/${name}`, number: Number(number) } : null;
}
