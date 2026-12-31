import { z } from 'zod';

export type PullRequestState = 'draft' | 'open' | 'merged' | 'closed';

export type ReviewState = 'waiting' | 'approved' | 'changesRequested';

export type CheckState = 'pending' | 'passing' | 'failing';

export interface CodeUser {
  login: string;
  name: string;
  photo: string | null;
}

export interface CodePerson extends CodeUser {
  id: string;
}

export interface CodeLabel {
  id: string;
  name: string;
  color: string;
}

export interface Reviewer extends CodePerson {
  kind: 'user' | 'team' | 'bot';
  state: 'requested' | 'approved' | 'changesRequested' | 'commented';
}

export interface PullRequest {
  id: string;
  repository: string;
  number: number;
  title: string;
  url: string;
  author: CodeUser;
  state: PullRequestState;
  review: ReviewState | null;
  reviewers: Reviewer[];
  checks: CheckState | null;
  headCommit: string;
  branch: string;
  baseBranch: string;
  additions: number;
  deletions: number;
  changedFiles: number;
  comments: number;
  taskIds: string[];
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
}

export interface ReviewRequests {
  id: string;
  pullRequestIds: string[];
}

export type DiffSide = 'old' | 'new';

export interface CodeComment {
  id: string;
  author: CodeUser;
  html: string;
  text: string;
  mayEdit: boolean;
  mayDelete: boolean;
  createdAt: string;
}

export interface ReviewThread {
  id: string;
  path: string;
  line: number | null;
  side: DiffSide;
  isResolved: boolean;
  isOutdated: boolean;
  comments: CodeComment[];
}

export type ReviewVerdict = 'comment' | 'approve' | 'requestChanges';

export type PullRequestEvent = CodeComment & ({ kind: 'comment' } | { kind: 'review'; verdict: ReviewVerdict } | { kind: 'commit' });

export interface Check {
  id: string;
  name: string;
  state: CheckState | 'skipped';
  url: string | null;
}

export const MERGE_METHODS = ['squash', 'merge', 'rebase'] as const;

export type MergeMethod = (typeof MERGE_METHODS)[number];

export type MergeObstacle = 'conflicts' | 'behind' | 'rules' | 'checking';

export interface PullRequestDetails {
  pullRequest: PullRequest;
  html: string;
  text: string;
  labels: CodeLabel[];
  assignees: CodePerson[];
  events: PullRequestEvent[];
  threads: ReviewThread[];
  checks: Check[];
  mergeMethods: MergeMethod[];
  obstacle: MergeObstacle | null;
  isOwn: boolean;
  mayUpdate: boolean;
  mayTriage: boolean;
}

export interface PullRequestOptions {
  people: CodePerson[];
  labels: CodeLabel[];
  branches: string[];
}

export interface ChangedFile {
  path: string;
  previousPath: string | null;
  change: 'added' | 'removed' | 'modified' | 'renamed';
  additions: number;
  deletions: number;
  patch: string | null;
  isViewed: boolean;
}

export interface ChangedFiles {
  files: ChangedFile[];
  isComplete: boolean;
}

const id = z.string().min(1).max(200);
const text = z.string().trim().min(1).max(60_000);
const path = z.string().min(1).max(4_000);
const ids = z.array(id).max(100);

const lineCommentSchema = z.object({ path, line: z.number().int().positive(), side: z.enum(['old', 'new']), body: text });

export type LineComment = z.infer<typeof lineCommentSchema>;

export const pullRequestActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('comment'), body: text }),
  z.object({
    type: z.literal('review'),
    verdict: z.enum(['comment', 'approve', 'requestChanges']),
    body: z.string().trim().max(60_000),
    comments: z.array(lineCommentSchema).max(200),
    commit: id,
  }),
  z.object({ type: z.literal('reply'), threadId: id, body: text }),
  z.object({ type: z.literal('resolveThread'), threadId: id, on: z.boolean() }),
  z.object({
    type: z.literal('update'),
    title: z.string().trim().min(1).max(256).optional(),
    body: z.string().max(60_000).optional(),
    baseBranch: z.string().min(1).max(250).optional(),
    labelIds: ids.optional(),
    assigneeIds: ids.optional(),
  }),
  z.object({ type: z.literal('requestReviews'), userIds: ids, teamIds: ids, botIds: ids }),
  z.object({ type: z.literal('editComment'), commentId: id, of: z.enum(['conversation', 'review', 'thread']), body: text }),
  z.object({ type: z.literal('deleteComment'), commentId: id, of: z.enum(['conversation', 'thread']) }),
  z.object({ type: z.literal('merge'), method: z.enum(MERGE_METHODS), commit: id }),
  z.object({ type: z.literal('setDraft'), on: z.boolean() }),
  z.object({ type: z.literal('setOpen'), on: z.boolean() }),
  z.object({ type: z.literal('setViewed'), path, on: z.boolean() }),
]);

export type PullRequestAction = z.infer<typeof pullRequestActionSchema>;

export interface CodeHostInfo {
  name: string;
  account: CodeUser | null;
}

export const PULL_REQUEST_STAGES = ['draft', 'inReview', 'changesRequested', 'approved', 'merged', 'closed'] as const;

export type PullRequestStage = (typeof PULL_REQUEST_STAGES)[number];

export function stageOf({ state, review }: Pick<PullRequest, 'state' | 'review'>): PullRequestStage {
  if (state !== 'open') {
    return state;
  }
  return review === null || review === 'waiting' ? 'inReview' : review;
}

export function isOpenPullRequest({ state }: Pick<PullRequest, 'state'>): boolean {
  return state === 'open' || state === 'draft';
}
