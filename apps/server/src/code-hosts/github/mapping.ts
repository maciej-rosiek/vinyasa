import type {
  ChangedFile,
  Check,
  CheckState,
  CodeComment,
  CodeLabel,
  CodePerson,
  CodeUser,
  MergeMethod,
  MergeObstacle,
  PullRequestEvent,
  PullRequestState,
  ReviewState,
  ReviewVerdict,
  Reviewer,
} from '@vinyasa/core';
import type { DetailsSnapshot, PullRequestSnapshot } from '../port.ts';
import type { ActorNode, CheckNode, CommentNode, DetailsNode, FileNode, LabelNode, PersonNode, PullRequestNode } from './schemas.ts';

const NOBODY: CodeUser = { login: 'ghost', name: 'Deleted user', photo: null };
const WRITERS: ReadonlySet<string | null> = new Set(['ADMIN', 'MAINTAIN', 'WRITE']);
const TRIAGERS: ReadonlySet<string | null> = new Set([...WRITERS, 'TRIAGE']);
const FAILED: ReadonlySet<string | null> = new Set(['FAILURE', 'ERROR', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE']);
const SKIPPED: ReadonlySet<string | null> = new Set(['SKIPPED', 'NEUTRAL', 'STALE']);

export function snapshotOf(node: PullRequestNode): PullRequestSnapshot {
  const reviewers = reviewersOf(node);
  return {
    repositoryId: node.repository.id,
    text: node.body,
    pullRequest: {
      id: node.id,
      repository: node.repository.nameWithOwner,
      number: node.number,
      title: node.title,
      url: node.url,
      author: userOf(node.author),
      state: stateOf(node),
      review: reviewStateOf(node.reviewDecision, reviewers),
      reviewers,
      checks: node.statusCheckRollup && checkStateOf(node.statusCheckRollup.state),
      headCommit: node.headRefOid,
      branch: node.headRefName,
      baseBranch: node.baseRefName,
      additions: node.additions,
      deletions: node.deletions,
      changedFiles: node.changedFiles,
      comments: node.totalCommentsCount ?? 0,
      createdAt: node.createdAt,
      updatedAt: node.updatedAt,
      closedAt: node.closedAt,
    },
  };
}

export function detailsOf(repository: DetailsNode, appMayMerge: boolean): DetailsSnapshot {
  const { pullRequest: node } = repository;
  return {
    snapshot: snapshotOf(node),
    html: node.bodyHTML,
    text: node.body,
    labels: node.labels.map(labelOf),
    assignees: node.assignees.map(personOf),
    events: eventsOf(node),
    threads: node.reviewThreads.map((thread) => ({
      id: thread.id,
      path: thread.path,
      line: thread.line ?? thread.originalLine,
      side: thread.diffSide === 'LEFT' ? 'old' : 'new',
      isResolved: thread.isResolved,
      isOutdated: thread.isOutdated,
      comments: thread.comments.map(commentOf),
    })),
    checks: (node.latestChecks?.contexts ?? []).map(checkOf),
    mergeMethods: appMayMerge && WRITERS.has(repository.viewerPermission) ? mergeMethodsOf(repository) : [],
    obstacle: obstacleOf(node),
    isOwn: node.viewerDidAuthor,
    mayUpdate: node.viewerCanUpdate,
    mayTriage: TRIAGERS.has(repository.viewerPermission),
  };
}

export function fileOf(node: FileNode, isViewed: boolean): ChangedFile {
  return {
    path: node.filename,
    previousPath: node.previous_filename ?? null,
    change: node.status === 'added' || node.status === 'removed' || node.status === 'renamed' ? node.status : 'modified',
    additions: node.additions,
    deletions: node.deletions,
    patch: node.patch ?? null,
    isViewed,
  };
}

export function userOf(actor: ActorNode): CodeUser {
  return actor ? { login: actor.login, name: actor.name || actor.login, photo: actor.avatarUrl } : NOBODY;
}

export function personOf({ id, ...user }: PersonNode): CodePerson {
  return { id, ...userOf(user) };
}

export function labelOf({ id, name, color }: LabelNode): CodeLabel {
  return { id, name, color: `#${color}` };
}

function stateOf({ state, isDraft }: PullRequestNode): PullRequestState {
  switch (state) {
    case 'MERGED':
      return 'merged';
    case 'CLOSED':
      return 'closed';
    case 'OPEN':
      return isDraft ? 'draft' : 'open';
  }
}

function reviewersOf({ reviewRequests, latestReviews, author }: PullRequestNode): Reviewer[] {
  const requested = reviewRequests.flatMap(({ requestedReviewer }): Reviewer[] => {
    if (requestedReviewer === null || requestedReviewer.__typename === 'EnterpriseTeam') {
      return [];
    }
    if (requestedReviewer.__typename === 'Team') {
      const { id, login, teamName: name, teamPhoto: photo } = requestedReviewer;
      return [{ id, login, name, photo, kind: 'team', state: 'requested' }];
    }
    const kind = requestedReviewer.__typename === 'Bot' ? 'bot' : 'user';
    return [{ id: requestedReviewer.id, ...userOf(requestedReviewer), kind, state: 'requested' }];
  });
  const isRequested = new Set(requested.map(({ login }) => login));
  const reviewed = latestReviews.flatMap((review): Reviewer[] => {
    const user = userOf(review.author);
    const isShown = !isRequested.has(user.login) && user.login !== author?.login && review.state !== 'PENDING';
    return isShown ? [{ id: review.author?.id ?? '', ...user, kind: 'user', state: opinionOf(review.state) }] : [];
  });
  return [...reviewed, ...requested];
}

function opinionOf(state: string): Reviewer['state'] {
  if (state === 'APPROVED') {
    return 'approved';
  }
  return state === 'CHANGES_REQUESTED' ? 'changesRequested' : 'commented';
}

function reviewStateOf(decision: string | null, reviewers: Reviewer[]): ReviewState | null {
  const has = (state: Reviewer['state']) => reviewers.some((reviewer) => reviewer.state === state);
  if (decision === 'CHANGES_REQUESTED' || (decision === null && has('changesRequested'))) {
    return 'changesRequested';
  }
  if (decision === 'APPROVED' || (decision === null && has('approved'))) {
    return 'approved';
  }
  return decision === 'REVIEW_REQUIRED' || has('requested') ? 'waiting' : null;
}

function checkStateOf(state: string): CheckState {
  if (state === 'SUCCESS') {
    return 'passing';
  }
  return FAILED.has(state) ? 'failing' : 'pending';
}

function checkOf(node: CheckNode): Check {
  if (node.__typename === 'StatusContext') {
    return { id: node.id, name: node.context, state: checkStateOf(node.state), url: node.targetUrl };
  }
  const isSkipped = SKIPPED.has(node.conclusion);
  return {
    id: node.id,
    name: node.name,
    state: isSkipped ? 'skipped' : node.conclusion === null ? 'pending' : checkStateOf(node.conclusion),
    url: node.detailsUrl ?? node.url,
  };
}

function commentOf(node: CommentNode): CodeComment {
  const { id, author, bodyHTML: html, body: text, createdAt, viewerCanUpdate: mayEdit, viewerCanDelete: mayDelete } = node;
  return { id, author: userOf(author), html, text, mayEdit, mayDelete, createdAt };
}

function eventsOf(node: DetailsNode['pullRequest']): PullRequestEvent[] {
  const comments = node.comments.map((comment) => ({ kind: 'comment' as const, ...commentOf(comment) }));
  const reviews = node.reviews
    .filter(({ state, bodyHTML }) => state !== 'PENDING' && (state !== 'COMMENTED' || bodyHTML !== ''))
    .map((review) => ({
      kind: 'review' as const,
      ...commentOf(review),
      verdict: verdictOf(review.state),
      createdAt: review.submittedAt ?? review.createdAt,
    }));
  const commits = node.commits.map(({ commit }) => ({
    kind: 'commit' as const,
    id: commit.id,
    author: commit.author?.user
      ? userOf(commit.author.user)
      : { login: '', name: commit.author?.name ?? 'Somebody', photo: commit.author?.avatarUrl ?? null },
    html: commit.messageHeadlineHTML,
    text: '',
    mayEdit: false,
    mayDelete: false,
    createdAt: commit.committedDate,
  }));
  return [...commits, ...comments, ...reviews].toSorted((left, right) => left.createdAt.localeCompare(right.createdAt));
}

function verdictOf(state: string): ReviewVerdict {
  if (state === 'APPROVED') {
    return 'approve';
  }
  return state === 'CHANGES_REQUESTED' ? 'requestChanges' : 'comment';
}

function mergeMethodsOf(repository: DetailsNode): MergeMethod[] {
  const methods: MergeMethod[] = [
    ...(repository.squashMergeAllowed ? ['squash' as const] : []),
    ...(repository.mergeCommitAllowed ? ['merge' as const] : []),
    ...(repository.rebaseMergeAllowed ? ['rebase' as const] : []),
  ];
  const preferred = repository.viewerDefaultMergeMethod.toLowerCase();
  return methods.toSorted((left, right) => Number(right === preferred) - Number(left === preferred));
}

function obstacleOf({ mergeable, mergeStateStatus }: DetailsNode['pullRequest']): MergeObstacle | null {
  if (mergeable === 'CONFLICTING' || mergeStateStatus === 'DIRTY') {
    return 'conflicts';
  }
  switch (mergeStateStatus) {
    case 'BEHIND':
      return 'behind';
    case 'BLOCKED':
      return 'rules';
    case 'UNKNOWN':
      return 'checking';
    default:
      return null;
  }
}
