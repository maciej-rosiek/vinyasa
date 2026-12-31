import { randomBytes } from 'node:crypto';

export interface PersonObject {
  login: string;
  name: string;
}

export interface LabelObject {
  id: string;
  name: string;
  color: string;
}

export interface RepositoryObject {
  id: string;
  name: string;
  labels: LabelObject[];
  readers: Set<string>;
  writers: Set<string>;
}

export interface FileObject {
  path: string;
  status: 'added' | 'removed' | 'modified' | 'renamed';
  patch: string | null;
  previousPath?: string;
}

export interface CommentObject {
  id: string;
  login: string;
  body: string;
  createdAt: string;
}

const LABELS = [
  ['bug', 'd73a4a'],
  ['documentation', '0075ca'],
  ['performance', 'fbca04'],
] as const;

export type Opinion = 'APPROVED' | 'CHANGES_REQUESTED' | 'COMMENTED';

export interface ThreadObject {
  id: string;
  path: string;
  line: number;
  side: 'LEFT' | 'RIGHT';
  isResolved: boolean;
  comments: CommentObject[];
}

export interface CheckObject {
  name: string;
  state: 'SUCCESS' | 'FAILURE' | 'PENDING';
}

export interface PullRequestObject {
  id: string;
  repository: RepositoryObject;
  number: number;
  title: string;
  body: string;
  login: string;
  isDraft: boolean;
  state: 'OPEN' | 'CLOSED' | 'MERGED';
  branch: string;
  headCommit: string;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  requested: Set<string>;
  assignees: string[];
  labels: LabelObject[];
  baseBranch: string;
  hasConflicts: boolean;
  files: FileObject[];
  comments: CommentObject[];
  reviews: (CommentObject & { state: Opinion })[];
  threads: ThreadObject[];
  checks: CheckObject[];
  commits: CommentObject[];
  viewed: Map<string, Set<string>>;
}

export interface NewPullRequest {
  title: string;
  login: string;
  body?: string;
  branch?: string;
  isDraft?: boolean;
  requested?: string[];
  files?: FileObject[];
  checks?: CheckObject[];
  createdAt?: string;
}

export interface CodeEvent {
  name: string;
  repository: RepositoryObject;
  payload: Record<string, unknown>;
}

export class CodeWorld {
  readonly people = new Map<string, PersonObject>();
  readonly repositories = new Map<string, RepositoryObject>();
  readonly pullRequests = new Map<string, PullRequestObject>();
  onEvent: (event: CodeEvent) => void = () => {};
  #lastNumber = 100;

  addPerson(login: string, name: string): PersonObject {
    const person = { login, name };
    this.people.set(login, person);
    return person;
  }

  addRepository(name: string, { readers, writers = readers }: { readers: string[]; writers?: string[] }): RepositoryObject {
    const labels = LABELS.map(([label, color]) => ({ id: newId('LA'), name: label, color }));
    const repository = { id: newId('R'), name, labels, readers: new Set(readers), writers: new Set(writers) };
    this.repositories.set(repository.id, repository);
    return repository;
  }

  open(repository: RepositoryObject, wanted: NewPullRequest): PullRequestObject {
    const { title, login, body = '', isDraft = false, requested = [], files = [], checks = [], createdAt = now() } = wanted;
    this.#lastNumber += 1;
    const pullRequest: PullRequestObject = {
      id: newId('PR'),
      repository,
      number: this.#lastNumber,
      title,
      body,
      login,
      isDraft,
      state: 'OPEN',
      branch: wanted.branch ?? title.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-'),
      headCommit: randomBytes(20).toString('hex'),
      createdAt,
      updatedAt: createdAt,
      closedAt: null,
      requested: new Set(requested),
      assignees: [],
      labels: [],
      baseBranch: 'main',
      hasConflicts: false,
      files,
      comments: [],
      reviews: [],
      threads: [],
      checks,
      commits: [{ id: newId('C'), login, body: title, createdAt }],
      viewed: new Map(),
    };
    this.pullRequests.set(pullRequest.id, pullRequest);
    this.#announce(pullRequest);
    return pullRequest;
  }

  change(pullRequest: PullRequestObject, changes: Partial<PullRequestObject>): void {
    Object.assign(pullRequest, changes, { updatedAt: now() });
    this.#announce(pullRequest);
  }

  comment(pullRequest: PullRequestObject, login: string, body: string): void {
    this.change(pullRequest, { comments: [...pullRequest.comments, comment(login, body)] });
  }

  review(
    pullRequest: PullRequestObject,
    login: string,
    state: Opinion,
    body = '',
    threads: Omit<ThreadObject, 'id' | 'comments' | 'isResolved'>[] = [],
  ): void {
    pullRequest.requested.delete(login);
    this.change(pullRequest, { reviews: [...pullRequest.reviews, { ...comment(login, body), state }] });
    threads.forEach((thread) => pullRequest.threads.push({ ...thread, id: newId('PRRT'), isResolved: false, comments: [] }));
  }

  discuss(pullRequest: PullRequestObject, place: Pick<ThreadObject, 'path' | 'line' | 'side'>, login: string, body: string): ThreadObject {
    const thread: ThreadObject = { ...place, id: newId('PRRT'), isResolved: false, comments: [comment(login, body)] };
    this.change(pullRequest, { threads: [...pullRequest.threads, thread] });
    return thread;
  }

  reply(thread: ThreadObject, login: string, body: string): void {
    thread.comments.push(comment(login, body));
  }

  commentWith(id: string): { pullRequest: PullRequestObject; comment: CommentObject } | undefined {
    for (const pullRequest of this.pullRequests.values()) {
      const { comments, reviews, threads } = pullRequest;
      const found = [...comments, ...reviews, ...threads.flatMap((thread) => thread.comments)].find((candidate) => candidate.id === id);
      if (found) {
        return { pullRequest, comment: found };
      }
    }
    return undefined;
  }

  removeComment(pullRequest: PullRequestObject, id: string): void {
    const isKept = (candidate: CommentObject) => candidate.id !== id;
    const threads = pullRequest.threads.map((thread) => ({ ...thread, comments: thread.comments.filter(isKept) }));
    this.change(pullRequest, {
      comments: pullRequest.comments.filter(isKept),
      threads: threads.filter(({ comments }) => comments.length > 0),
    });
  }

  finishChecks(pullRequest: PullRequestObject, state: CheckObject['state']): void {
    pullRequest.checks = pullRequest.checks.map(({ name }) => ({ name, state }));
    const { repository, headCommit } = pullRequest;
    this.onEvent({ name: 'check_suite', repository, payload: { check_suite: { head_sha: headCommit } } });
  }

  close(pullRequest: PullRequestObject, state: 'CLOSED' | 'MERGED'): void {
    this.change(pullRequest, { state, closedAt: now() });
  }

  #announce(pullRequest: PullRequestObject): void {
    const { repository, id } = pullRequest;
    this.onEvent({ name: 'pull_request', repository, payload: { pull_request: { node_id: id } } });
  }
}

function comment(login: string, body: string): CommentObject {
  return { id: newId('IC'), login, body, createdAt: now() };
}

function newId(prefix: string): string {
  return `${prefix}_${randomBytes(8).toString('hex')}`;
}

function now(): string {
  return new Date().toISOString().replace(/\.\d+Z$/, 'Z');
}
