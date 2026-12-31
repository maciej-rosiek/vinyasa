import type { CodePerson, DiffSide, MergeMethod, PullRequestAction, ReviewVerdict } from '@vinyasa/core';
import type { CodeHostConnection, PullRequestAddress, Repository } from '../port.ts';
import type { GitHubClient } from './client.ts';
import { detailsOf, fileOf, labelOf, personOf, snapshotOf, userOf } from './mapping.ts';
import * as queries from './queries.ts';
import * as schemas from './schemas.ts';

const MAX_PAGES = 100;
const MAX_FILE_PAGES = 10;
const MAX_PEOPLE_PAGES = 10;
const NODES_PER_QUERY = 50;
const PERMISSIONS_MS = 300_000;

const SIDE: Record<DiffSide, string> = { old: 'LEFT', new: 'RIGHT' };
const REVIEW_EVENT: Record<ReviewVerdict, string> = { comment: 'COMMENT', approve: 'APPROVE', requestChanges: 'REQUEST_CHANGES' };
const MERGE_METHOD: Record<MergeMethod, string> = { squash: 'SQUASH', merge: 'MERGE', rebase: 'REBASE' };

interface InstalledRepository extends Repository {
  mayMerge: boolean;
}

export function gitHubConnection(client: GitHubClient): CodeHostConnection {
  let installed: { repositories: Promise<InstalledRepository[]>; at: number } | null = null;

  async function readInstalled(): Promise<InstalledRepository[]> {
    const installations = await client.list('/user/installations', schemas.installationsSchema, MAX_PAGES);
    const repositories = await Promise.all(
      installations.map(async ({ id, permissions }) => {
        const found = await client.list(`/user/installations/${id}/repositories`, schemas.repositoriesSchema, MAX_PAGES);
        const mayMerge = permissions['contents'] === 'write';
        return found.map((repository) => ({ id: repository.node_id, name: repository.full_name, mayMerge }));
      }),
    );
    return repositories.flat();
  }

  function repositoriesOf(maxAgeMs: number): Promise<InstalledRepository[]> {
    if (installed && installed.at > Date.now() - maxAgeMs) {
      return installed.repositories;
    }
    const repositories = readInstalled();
    installed = { repositories, at: Date.now() };
    repositories.catch(() => {
      installed = null;
    });
    return repositories;
  }

  async function viewedPaths(address: PullRequestAddress): Promise<Set<string>> {
    const viewed = new Set<string>();
    let after: string | null = null;
    for (let page = 0; page < MAX_FILE_PAGES; page += 1) {
      const variables: Record<string, unknown> = { ...variablesOf(address), after };
      const { repository } = await client.query(queries.VIEWED_FILES, variables, schemas.viewedFilesSchema);
      const { files } = repository.pullRequest;
      files?.nodes.forEach((file) => file?.viewerViewedState === 'VIEWED' && viewed.add(file.path));
      if (!files?.pageInfo.hasNextPage) {
        break;
      }
      after = files.pageInfo.endCursor;
    }
    return viewed;
  }

  async function peopleOf(address: PullRequestAddress): Promise<CodePerson[]> {
    const people: CodePerson[] = [];
    let after: string | null = null;
    for (let page = 0; page < MAX_PEOPLE_PAGES; page += 1) {
      const variables: Record<string, unknown> = { ...repositoryOf(address), after };
      const { repository } = await client.query(queries.PEOPLE, variables, schemas.peopleSchema);
      const { nodes, pageInfo } = repository.assignableUsers;
      people.push(...nodes.flatMap((node) => (node ? [personOf(node)] : [])));
      if (!pageInfo.hasNextPage) {
        break;
      }
      after = pageInfo.endCursor;
    }
    return people;
  }

  return {
    async user() {
      return userOf((await client.query('query { viewer { login name avatarUrl } }', {}, schemas.userSchema)).viewer);
    },

    repositories: () => repositoriesOf(0),

    async latestChanges(repositoryIds) {
      const latest = new Map<string, string>();
      for (const ids of inParts(repositoryIds)) {
        const { nodes } = await client.query(queries.LATEST_CHANGES, { ids }, schemas.latestChangesSchema);
        for (const repository of nodes) {
          const [newest] = repository?.pullRequests ?? [];
          if (repository && newest) {
            latest.set(repository.id, newest.updatedAt);
          }
        }
      }
      return latest;
    },

    async *pullRequestsSince(id, since) {
      let after: string | null = null;
      do {
        const variables: Record<string, unknown> = { id, after };
        const { node } = await client.query(queries.CHANGED_PULL_REQUESTS, variables, schemas.changedPullRequestsSchema);
        const { nodes, pageInfo } = node.pullRequests;
        const changed = nodes.filter((found) => found !== null && found.updatedAt >= since);
        yield changed.flatMap((found) => (found ? [snapshotOf(found)] : []));
        after = pageInfo.hasNextPage && changed.length === nodes.length ? pageInfo.endCursor : null;
      } while (after !== null);
    },

    async pullRequests(wanted) {
      const found = [];
      for (const ids of inParts(wanted)) {
        const { nodes } = await client.query(queries.PULL_REQUESTS, { ids }, schemas.pullRequestsSchema);
        found.push(...nodes.flatMap((node) => (node ? [snapshotOf(node)] : [])));
      }
      return found;
    },

    async reviewRequests() {
      const query = 'is:open is:pr archived:false review-requested:@me';
      const { search } = await client.query(queries.REVIEW_REQUESTS, { query }, schemas.reviewRequestsSchema);
      return search.flatMap(({ id }) => id ?? []);
    },

    async details(address) {
      const [{ repository }, repositories] = await Promise.all([
        client.query(queries.DETAILS, variablesOf(address), schemas.detailsSchema),
        repositoriesOf(PERMISSIONS_MS),
      ]);
      const mayMerge = repositories.some(({ id, mayMerge: isAllowed }) => isAllowed && id === repository.pullRequest.repository.id);
      return detailsOf(repository, mayMerge);
    },

    async files(address) {
      const [nodes, viewed] = await Promise.all([
        client.list(`/repos/${address.repository}/pulls/${address.number}/files`, schemas.filesSchema, MAX_FILE_PAGES),
        viewedPaths(address),
      ]);
      return { files: nodes.map((node) => fileOf(node, viewed.has(node.filename))), isComplete: nodes.length < MAX_FILE_PAGES * 100 };
    },

    async options(address) {
      const [{ repository }, people] = await Promise.all([
        client.query(queries.OPTIONS, repositoryOf(address), schemas.optionsSchema),
        peopleOf(address),
      ]);
      return { people, labels: repository.labels.map(labelOf), branches: repository.refs.map(({ name }) => name) };
    },

    act: (pullRequestId, action) => act(client, pullRequestId, action),
  };
}

function act(client: GitHubClient, pullRequestId: string, action: PullRequestAction): Promise<void> {
  switch (action.type) {
    case 'comment':
      return client.mutate(queries.COMMENT, { subjectId: pullRequestId, body: action.body });
    case 'review':
      return client.mutate(queries.REVIEW, {
        pullRequestId,
        commitOID: action.commit,
        event: REVIEW_EVENT[action.verdict],
        ...(action.body === '' ? {} : { body: action.body }),
        threads: action.comments.map(({ path, line, side, body }) => ({ path, line, side: SIDE[side], body })),
      });
    case 'reply':
      return client.mutate(queries.REPLY, { pullRequestReviewThreadId: action.threadId, body: action.body });
    case 'resolveThread':
      return client.mutate(action.on ? queries.RESOLVE_THREAD : queries.UNRESOLVE_THREAD, { threadId: action.threadId });
    case 'update':
      return client.mutate(queries.UPDATE, {
        pullRequestId,
        title: action.title,
        body: action.body,
        baseRefName: action.baseBranch,
        labelIds: action.labelIds,
        assigneeIds: action.assigneeIds,
      });
    case 'requestReviews': {
      const { userIds, teamIds, botIds } = action;
      return client.mutate(queries.REQUEST_REVIEWS, { pullRequestId, userIds, teamIds, botIds, union: false });
    }
    case 'editComment':
      return editComment(client, action);
    case 'deleteComment':
      return client.mutate(action.of === 'thread' ? queries.DELETE_LINE_COMMENT : queries.DELETE_COMMENT, { id: action.commentId });
    case 'merge':
      return client.mutate(queries.MERGE, { pullRequestId, mergeMethod: MERGE_METHOD[action.method], expectedHeadOid: action.commit });
    case 'setDraft':
      return client.mutate(action.on ? queries.TO_DRAFT : queries.TO_READY, { pullRequestId });
    case 'setOpen':
      return client.mutate(action.on ? queries.REOPEN : queries.CLOSE, { pullRequestId });
    case 'setViewed':
      return client.mutate(action.on ? queries.MARK_VIEWED : queries.UNMARK_VIEWED, { pullRequestId, path: action.path });
  }
}

function editComment(
  client: GitHubClient,
  { commentId: id, of, body }: Extract<PullRequestAction, { type: 'editComment' }>,
): Promise<void> {
  switch (of) {
    case 'conversation':
      return client.mutate(queries.EDIT_COMMENT, { id, body });
    case 'review':
      return client.mutate(queries.EDIT_REVIEW, { pullRequestReviewId: id, body });
    case 'thread':
      return client.mutate(queries.EDIT_LINE_COMMENT, { pullRequestReviewCommentId: id, body });
  }
}

function repositoryOf({ repository }: PullRequestAddress): Record<string, unknown> {
  const [owner = '', name = ''] = repository.split('/');
  return { owner, name };
}

function variablesOf(address: PullRequestAddress): Record<string, unknown> {
  return { ...repositoryOf(address), number: address.number };
}

function inParts(ids: readonly string[]): string[][] {
  return Array.from({ length: Math.ceil(ids.length / NODES_PER_QUERY) }, (_, index) =>
    ids.slice(index * NODES_PER_QUERY, (index + 1) * NODES_PER_QUERY),
  );
}
