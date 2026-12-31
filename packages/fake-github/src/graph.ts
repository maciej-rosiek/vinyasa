import { schema as gitHubSchema } from '@octokit/graphql-schema';
import { GraphQLError, buildSchema, graphql } from 'graphql';
import { marked } from 'marked';
import { z } from 'zod';
import type { CodeWorld, CommentObject, FileObject, PullRequestObject, RepositoryObject, ThreadObject } from './world.ts';

const schema = buildSchema(gitHubSchema.idl, { assumeValid: true });

const threadSchema = z.object({ path: z.string(), line: z.number(), side: z.enum(['LEFT', 'RIGHT']), body: z.string() });
const inputSchema = z.object({
  input: z.object({
    subjectId: z.string().optional(),
    pullRequestId: z.string().optional(),
    pullRequestReviewThreadId: z.string().optional(),
    threadId: z.string().optional(),
    path: z.string().default(''),
    body: z.string().optional(),
    event: z.enum(['COMMENT', 'APPROVE', 'REQUEST_CHANGES']).default('COMMENT'),
    threads: z.array(threadSchema).default([]),
    expectedHeadOid: z.string().optional(),
    id: z.string().optional(),
    pullRequestReviewId: z.string().optional(),
    pullRequestReviewCommentId: z.string().optional(),
    title: z.string().optional(),
    baseRefName: z.string().optional(),
    labelIds: z.array(z.string()).optional(),
    assigneeIds: z.array(z.string()).optional(),
    userIds: z.array(z.string()).default([]),
  }),
});

const OPINIONS = { COMMENT: 'COMMENTED', APPROVE: 'APPROVED', REQUEST_CHANGES: 'CHANGES_REQUESTED' } as const;
const DONE = { clientMutationId: null };

interface Page {
  first?: number;
  last?: number;
  after?: string | null;
}

export function answerQuery(world: CodeWorld, login: string, source: string, variables: Record<string, unknown>) {
  return graphql({ schema, source, variableValues: variables, rootValue: rootFor(world, login) });
}

function rootFor(world: CodeWorld, viewer: string) {
  const mayRead = ({ readers }: RepositoryObject) => readers.has(viewer);
  const pullRequests = () => [...world.pullRequests.values()].filter(({ repository }) => mayRead(repository));

  const node = ({ id }: { id: string }) => {
    const repository = world.repositories.get(id);
    if (repository) {
      return mayRead(repository) ? repositoryNode(repository) : null;
    }
    const pullRequest = world.pullRequests.get(id);
    return pullRequest && mayRead(pullRequest.repository) ? pullRequestNode(pullRequest) : null;
  };

  const actor = (login: string) => ({
    __typename: 'User',
    id: `U_${login}`,
    login,
    name: world.people.get(login)?.name ?? login,
    avatarUrl: avatarOf(world.people.get(login)?.name ?? login),
  });

  const commentNode = ({ id, login, body, createdAt }: CommentObject) => ({
    __typename: 'IssueComment',
    id,
    createdAt,
    body,
    bodyHTML: htmlOf(body),
    author: actor(login),
    viewerCanUpdate: login === viewer,
    viewerCanDelete: login === viewer,
  });

  const threadNode = (thread: ThreadObject) => ({
    ...thread,
    originalLine: thread.line,
    diffSide: thread.side,
    isOutdated: false,
    comments: pageOf(thread.comments.map(commentNode)),
  });

  const repositoryNode = (repository: RepositoryObject) => ({
    __typename: 'Repository',
    id: repository.id,
    nameWithOwner: repository.name,
    viewerPermission: repository.writers.has(viewer) ? 'WRITE' : 'READ',
    mergeCommitAllowed: true,
    squashMergeAllowed: true,
    rebaseMergeAllowed: false,
    viewerDefaultMergeMethod: 'SQUASH',
    labels: pageOf(repository.labels),
    refs: pageOf(['main', 'next', 'release'].map((name) => ({ name }))),
    assignableUsers: pageOf([...repository.writers].map(actor)),
    pullRequests: pageOf(
      pullRequests()
        .filter((pullRequest) => pullRequest.repository === repository)
        .toSorted((left, right) => right.updatedAt.localeCompare(left.updatedAt))
        .map(pullRequestNode),
    ),
    pullRequest({ number }: { number: number }) {
      const found = pullRequests().find((pullRequest) => pullRequest.repository === repository && pullRequest.number === number);
      return found ? pullRequestNode(found) : missing();
    },
  });

  function pullRequestNode(pullRequest: PullRequestObject): Record<string, unknown> {
    const { repository, login, files, checks, reviews, requested, comments, threads, headCommit, branch } = pullRequest;
    const latest = new Map(reviews.map((review) => [review.login, review]));
    const rollup =
      checks.length === 0 ? null : { state: rollupOf(checks.map(({ state }) => state)), contexts: pageOf(checks.map(checkNode)) };
    return {
      ...pullRequest,
      __typename: 'PullRequest',
      url: `https://github.com/${repository.name}/pull/${pullRequest.number}`,
      repository: { id: repository.id, nameWithOwner: repository.name },
      author: actor(login),
      bodyHTML: htmlOf(pullRequest.body),
      additions: sum(files, '+'),
      deletions: sum(files, '-'),
      changedFiles: files.length,
      headRefName: branch,
      baseRefName: pullRequest.baseBranch,
      labels: pageOf(pullRequest.labels),
      assignees: pageOf(pullRequest.assignees.map(actor)),
      headRefOid: headCommit,
      totalCommentsCount: comments.length + threads.length,
      reviewDecision: decisionOf([...latest.values()].map(({ state }) => state)),
      statusCheckRollup: rollup,
      reviewRequests: pageOf([...requested].map((reviewer) => ({ requestedReviewer: actor(reviewer) }))),
      latestReviews: pageOf([...latest.values()].map((review) => ({ state: review.state, author: actor(review.login) }))),
      mergeable: pullRequest.hasConflicts ? 'CONFLICTING' : 'MERGEABLE',
      mergeStateStatus: pullRequest.hasConflicts ? 'DIRTY' : 'CLEAN',
      viewerDidAuthor: login === viewer,
      viewerCanUpdate: repository.writers.has(viewer),
      comments: pageOf(comments.map(commentNode)),
      reviews: pageOf(reviews.map((review) => ({ ...commentNode(review), state: review.state, submittedAt: review.createdAt }))),
      reviewThreads: pageOf(threads.map(threadNode)),
      commits: pageOf(
        pullRequest.commits.map((commit) => ({
          commit: {
            id: commit.id,
            messageHeadlineHTML: commit.body,
            committedDate: commit.createdAt,
            author: { name: commit.login, avatarUrl: actor(commit.login).avatarUrl, user: actor(commit.login) },
          },
        })),
      ),
      files: pageOf(
        files.map(({ path }) => ({ path, viewerViewedState: pullRequest.viewed.get(viewer)?.has(path) ? 'VIEWED' : 'UNVIEWED' })),
      ),
    };
  }

  function writable(id: string | undefined): PullRequestObject {
    const pullRequest = world.pullRequests.get(id ?? '');
    if (!pullRequest || !mayRead(pullRequest.repository)) {
      return missing();
    }
    return pullRequest;
  }

  function threadWith(id: string | undefined): { pullRequest: PullRequestObject; thread: ThreadObject } {
    for (const pullRequest of pullRequests()) {
      const thread = pullRequest.threads.find((candidate) => candidate.id === id);
      if (thread) {
        return { pullRequest, thread };
      }
    }
    return missing();
  }

  function ownComment(id: string | undefined) {
    const found = world.commentWith(id ?? '');
    return found?.comment.login === viewer ? found : missing();
  }

  const mutation = (work: (input: z.output<typeof inputSchema>['input']) => void) => (variables: unknown) => {
    work(inputSchema.parse(variables).input);
    return DONE;
  };
  const resolving = (isResolved: boolean) =>
    mutation(({ threadId }) => {
      threadWith(threadId).thread.isResolved = isResolved;
    });
  const changing = (changes: Partial<PullRequestObject>) => mutation(({ pullRequestId }) => world.change(writable(pullRequestId), changes));
  const viewing = (isViewed: boolean) =>
    mutation(({ pullRequestId, path }) => {
      const { viewed } = writable(pullRequestId);
      const paths = viewed.get(viewer) ?? new Set<string>();
      viewed.set(viewer, paths);
      if (isViewed) {
        paths.add(path);
      } else {
        paths.delete(path);
      }
    });

  const editing = mutation(({ id, pullRequestReviewId, pullRequestReviewCommentId, body = '' }) => {
    const { pullRequest, comment } = ownComment(id ?? pullRequestReviewId ?? pullRequestReviewCommentId);
    comment.body = body;
    world.change(pullRequest, {});
  });
  const deleting = mutation(({ id }) => {
    const { pullRequest, comment } = ownComment(id);
    world.removeComment(pullRequest, comment.id);
  });

  return {
    viewer: actor(viewer),
    node,
    nodes: ({ ids }: { ids: string[] }) => ids.map((id) => node({ id })),
    repository({ owner, name }: { owner: string; name: string }) {
      const found = [...world.repositories.values()].find((repository) => repository.name === `${owner}/${name}`);
      return found && mayRead(found) ? repositoryNode(found) : missing();
    },
    search: pageOf(
      pullRequests()
        .filter(({ state, requested }) => state === 'OPEN' && requested.has(viewer))
        .map(pullRequestNode),
    ),
    addComment: mutation(({ subjectId, body }) => world.comment(writable(subjectId), viewer, body ?? '')),
    addPullRequestReview: mutation(({ pullRequestId, event, body, threads }) => {
      const pullRequest = writable(pullRequestId);
      if (pullRequest.login === viewer && event !== 'COMMENT') {
        throw new Error('Can not approve your own pull request');
      }
      threads.forEach(({ body: text, ...place }) => world.discuss(pullRequest, place, viewer, text));
      world.review(pullRequest, viewer, OPINIONS[event], body ?? '');
    }),
    addPullRequestReviewThreadReply: mutation(({ pullRequestReviewThreadId, body }) => {
      const { pullRequest, thread } = threadWith(pullRequestReviewThreadId);
      world.reply(thread, viewer, body ?? '');
      world.change(pullRequest, {});
    }),
    resolveReviewThread: resolving(true),
    unresolveReviewThread: resolving(false),
    updatePullRequest: mutation(({ pullRequestId, title, body, baseRefName, labelIds, assigneeIds }) => {
      const pullRequest = writable(pullRequestId);
      const { labels } = pullRequest.repository;
      world.change(pullRequest, {
        ...(title === undefined ? {} : { title }),
        ...(body === undefined ? {} : { body }),
        ...(baseRefName === undefined ? {} : { baseBranch: baseRefName }),
        ...(labelIds === undefined ? {} : { labels: labels.filter(({ id }) => labelIds.includes(id)) }),
        ...(assigneeIds === undefined ? {} : { assignees: assigneeIds.map(loginIn) }),
      });
    }),
    requestReviews: mutation(({ pullRequestId, userIds }) =>
      world.change(writable(pullRequestId), { requested: new Set(userIds.map(loginIn)) }),
    ),
    updateIssueComment: editing,
    updatePullRequestReview: editing,
    updatePullRequestReviewComment: editing,
    deleteIssueComment: deleting,
    deletePullRequestReviewComment: deleting,
    mergePullRequest: mutation(({ pullRequestId, expectedHeadOid }) => {
      const pullRequest = writable(pullRequestId);
      if (!pullRequest.repository.writers.has(viewer) || expectedHeadOid !== pullRequest.headCommit) {
        throw new Error('Pull request is not mergeable');
      }
      world.close(pullRequest, 'MERGED');
    }),
    convertPullRequestToDraft: changing({ isDraft: true }),
    markPullRequestReadyForReview: changing({ isDraft: false }),
    closePullRequest: changing({ state: 'CLOSED' }),
    reopenPullRequest: changing({ state: 'OPEN', closedAt: null }),
    markFileAsViewed: viewing(true),
    unmarkFileAsViewed: viewing(false),
  };
}

function loginIn(userId: string): string {
  return userId.replace('U_', '');
}

function missing(): never {
  throw new GraphQLError('Could not resolve to a node', { extensions: { type: 'NOT_FOUND' } });
}

export function sum(files: readonly FileObject[], sign: '+' | '-'): number {
  return files.flatMap(({ patch }) => patch?.split('\n') ?? []).filter((line) => line.startsWith(sign)).length;
}

function checkNode({ name, state }: PullRequestObject['checks'][number]) {
  return {
    __typename: 'CheckRun',
    id: name,
    name,
    status: state === 'PENDING' ? 'IN_PROGRESS' : 'COMPLETED',
    conclusion: state === 'PENDING' ? null : state,
    detailsUrl: null,
    url: 'https://github.com',
  };
}

function rollupOf(states: string[]): string {
  return ['FAILURE', 'PENDING'].find((state) => states.includes(state)) ?? 'SUCCESS';
}

function decisionOf(states: string[]): string | null {
  return ['CHANGES_REQUESTED', 'APPROVED'].find((state) => states.includes(state)) ?? null;
}

function htmlOf(markdown: string): string {
  return marked.parse(markdown, { async: false, gfm: true });
}

function avatarOf(name: string): string {
  const letters = name
    .split(' ')
    .map((word) => word.charAt(0))
    .join('');
  const hue = [...name].reduce((total, letter) => total + letter.charCodeAt(0) * 7, 0) % 360;
  const picture = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="hsl(${hue} 40% 45%)"/><text x="20" y="26" font-family="sans-serif" font-size="16" font-weight="600" text-anchor="middle" fill="#fff">${letters}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(picture)}`;
}

function pageOf<T>(items: T[]) {
  return ({ first, last, after }: Page) => {
    const start = after ? Number(after) : last === undefined ? 0 : Math.max(0, items.length - last);
    const end = Math.min(items.length, start + (first ?? last ?? items.length));
    return {
      nodes: items.slice(start, end),
      totalCount: items.length,
      pageInfo: { hasNextPage: end < items.length, endCursor: String(end) },
    };
  };
}
