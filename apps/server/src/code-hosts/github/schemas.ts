import { z } from 'zod';

const actorSchema = z.object({ login: z.string(), name: z.string().nullish(), avatarUrl: z.string() }).nullable();

const authorSchema = actorSchema.unwrap().extend({ id: z.string() }).nullable();

const personSchema = z.object({ id: z.string(), login: z.string(), name: z.string().nullable(), avatarUrl: z.string() });

const labelSchema = z.object({ id: z.string(), name: z.string(), color: z.string() });

const reviewerSchema = z.discriminatedUnion('__typename', [
  z.object({
    __typename: z.literal(['User', 'Bot', 'Mannequin']),
    id: z.string(),
    login: z.string(),
    name: z.string().nullish(),
    avatarUrl: z.string(),
  }),
  z.object({ __typename: z.literal('Team'), id: z.string(), login: z.string(), teamName: z.string(), teamPhoto: z.string().nullable() }),
  z.object({ __typename: z.literal('EnterpriseTeam') }),
]);

export function nodesOf<T extends z.ZodType>(schema: T) {
  return z
    .object({ nodes: z.array(schema.nullable()).nullable() })
    .nullable()
    .transform((connection) => (connection?.nodes ?? []).filter((node) => node !== null));
}

export const pullRequestSchema = z.object({
  id: z.string(),
  number: z.number(),
  title: z.string(),
  url: z.string(),
  body: z.string(),
  isDraft: z.boolean(),
  state: z.enum(['OPEN', 'CLOSED', 'MERGED']),
  createdAt: z.string(),
  updatedAt: z.string(),
  closedAt: z.string().nullable(),
  additions: z.number(),
  deletions: z.number(),
  changedFiles: z.number(),
  headRefName: z.string(),
  baseRefName: z.string(),
  headRefOid: z.string(),
  totalCommentsCount: z.number().nullable(),
  reviewDecision: z.string().nullable(),
  author: actorSchema,
  repository: z.object({ id: z.string(), nameWithOwner: z.string() }),
  statusCheckRollup: z.object({ state: z.string() }).nullable(),
  reviewRequests: nodesOf(z.object({ requestedReviewer: reviewerSchema.nullable() })),
  latestReviews: nodesOf(z.object({ state: z.string(), author: authorSchema })),
});

const pageInfoSchema = z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullable() });

export const latestChangesSchema = z.object({
  nodes: z.array(z.object({ id: z.string(), pullRequests: nodesOf(z.object({ updatedAt: z.string() })) }).nullable()),
});

export const changedPullRequestsSchema = z.object({
  node: z.object({
    pullRequests: z.object({ pageInfo: pageInfoSchema, nodes: z.array(pullRequestSchema.nullable()) }),
  }),
});

export const pullRequestsSchema = z.object({ nodes: z.array(pullRequestSchema.nullable()) });

export const reviewRequestsSchema = z.object({ search: nodesOf(z.object({ id: z.string().optional() })) });

const commentSchema = z.object({
  id: z.string(),
  createdAt: z.string(),
  body: z.string(),
  bodyHTML: z.string(),
  author: actorSchema,
  viewerCanUpdate: z.boolean().default(false),
  viewerCanDelete: z.boolean().default(false),
});

const checkSchema = z.discriminatedUnion('__typename', [
  z.object({
    __typename: z.literal('CheckRun'),
    id: z.string(),
    name: z.string(),
    status: z.string(),
    conclusion: z.string().nullable(),
    detailsUrl: z.string().nullable(),
    url: z.string(),
  }),
  z.object({
    __typename: z.literal('StatusContext'),
    id: z.string(),
    context: z.string(),
    state: z.string(),
    targetUrl: z.string().nullable(),
  }),
]);

const detailedSchema = pullRequestSchema.extend({
  bodyHTML: z.string(),
  mergeable: z.string(),
  mergeStateStatus: z.string(),
  viewerDidAuthor: z.boolean(),
  viewerCanUpdate: z.boolean(),
  labels: nodesOf(labelSchema),
  assignees: nodesOf(personSchema),
  comments: nodesOf(commentSchema),
  reviews: nodesOf(commentSchema.extend({ state: z.string(), submittedAt: z.string().nullable() })),
  commits: nodesOf(
    z.object({
      commit: z.object({
        id: z.string(),
        messageHeadlineHTML: z.string(),
        committedDate: z.string(),
        author: z.object({ name: z.string().nullable(), avatarUrl: z.string(), user: actorSchema }).nullable(),
      }),
    }),
  ),
  reviewThreads: nodesOf(
    z.object({
      id: z.string(),
      path: z.string(),
      line: z.number().nullable(),
      originalLine: z.number().nullable(),
      diffSide: z.string(),
      isResolved: z.boolean(),
      isOutdated: z.boolean(),
      comments: nodesOf(commentSchema),
    }),
  ),
  latestChecks: z.object({ contexts: nodesOf(checkSchema) }).nullable(),
});

export const detailsSchema = z.object({
  repository: z.object({
    viewerPermission: z.string().nullable(),
    mergeCommitAllowed: z.boolean(),
    squashMergeAllowed: z.boolean(),
    rebaseMergeAllowed: z.boolean(),
    viewerDefaultMergeMethod: z.string(),
    pullRequest: detailedSchema,
  }),
});

export const optionsSchema = z.object({
  repository: z.object({ labels: nodesOf(labelSchema), refs: nodesOf(z.object({ name: z.string() })) }),
});

export const peopleSchema = z.object({
  repository: z.object({ assignableUsers: z.object({ pageInfo: pageInfoSchema, nodes: z.array(personSchema.nullable()) }) }),
});

export const viewedFilesSchema = z.object({
  repository: z.object({
    pullRequest: z.object({
      files: z
        .object({ pageInfo: pageInfoSchema, nodes: z.array(z.object({ path: z.string(), viewerViewedState: z.string() }).nullable()) })
        .nullable(),
    }),
  }),
});

export const filesSchema = z.array(
  z.object({
    filename: z.string(),
    previous_filename: z.string().optional(),
    status: z.string(),
    additions: z.number(),
    deletions: z.number(),
    patch: z.string().optional(),
  }),
);

export const userSchema = z.object({ viewer: z.object({ login: z.string(), name: z.string().nullable(), avatarUrl: z.string() }) });

export const installationsSchema = z
  .object({ installations: z.array(z.object({ id: z.number(), permissions: z.record(z.string(), z.string()) })) })
  .transform(({ installations }) => installations);

export const repositoriesSchema = z
  .object({ repositories: z.array(z.object({ node_id: z.string(), full_name: z.string() })) })
  .transform(({ repositories }) => repositories);

export type PullRequestNode = z.output<typeof pullRequestSchema>;
export type DetailsNode = z.output<typeof detailsSchema>['repository'];
export type CheckNode = z.output<typeof checkSchema>;
export type CommentNode = z.output<typeof commentSchema>;
export type PersonNode = z.output<typeof personSchema>;
export type LabelNode = z.output<typeof labelSchema>;
export type ActorNode = z.output<typeof actorSchema>;
export type FileNode = z.output<typeof filesSchema>[number];
