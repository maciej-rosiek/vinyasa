const PULL_REQUEST = `
  fragment PullRequestFields on PullRequest {
    id
    number
    title
    url
    body
    isDraft
    state
    createdAt
    updatedAt
    closedAt
    additions
    deletions
    changedFiles
    headRefName
    baseRefName
    headRefOid
    totalCommentsCount
    reviewDecision
    author { ...ActorFields }
    repository { id nameWithOwner }
    statusCheckRollup { state }
    reviewRequests(first: 20) {
      nodes {
        requestedReviewer {
          __typename
          ... on User { id login name avatarUrl }
          ... on Bot { id login avatarUrl }
          ... on Mannequin { id login avatarUrl }
          ... on Team { id login: combinedSlug teamName: name teamPhoto: avatarUrl }
        }
      }
    }
    latestReviews(first: 20) { nodes { state author { ...ActorFields ... on Node { id } } } }
  }
`;

const ACTOR = `
  fragment ActorFields on Actor {
    login
    avatarUrl
    ... on User { name }
  }
`;

const COMMENT_FIELDS = `
  fragment CommentFields on Comment {
    id
    createdAt
    body
    bodyHTML
    author { ...ActorFields }
    ... on Updatable { viewerCanUpdate }
    ... on Deletable { viewerCanDelete }
  }
`;

export const LATEST_CHANGES = `
  query LatestChanges($ids: [ID!]!) {
    nodes(ids: $ids) {
      ... on Repository {
        id
        pullRequests(first: 1, orderBy: { field: UPDATED_AT, direction: DESC }) { nodes { updatedAt } }
      }
    }
  }
`;

export const CHANGED_PULL_REQUESTS = `
  query ChangedPullRequests($id: ID!, $after: String) {
    node(id: $id) {
      ... on Repository {
        pullRequests(first: 25, after: $after, orderBy: { field: UPDATED_AT, direction: DESC }) {
          pageInfo { hasNextPage endCursor }
          nodes { ...PullRequestFields }
        }
      }
    }
  }
  ${PULL_REQUEST}
  ${ACTOR}
`;

export const PULL_REQUESTS = `
  query PullRequests($ids: [ID!]!) {
    nodes(ids: $ids) { ...PullRequestFields }
  }
  ${PULL_REQUEST}
  ${ACTOR}
`;

export const REVIEW_REQUESTS = `
  query ReviewRequests($query: String!) {
    search(type: ISSUE, query: $query, first: 100) { nodes { ... on PullRequest { id } } }
  }
`;

export const DETAILS = `
  query Details($owner: String!, $name: String!, $number: Int!) {
    repository(owner: $owner, name: $name) {
      viewerPermission
      mergeCommitAllowed
      squashMergeAllowed
      rebaseMergeAllowed
      viewerDefaultMergeMethod
      pullRequest(number: $number) {
        ...PullRequestFields
        bodyHTML
        mergeable
        mergeStateStatus
        viewerDidAuthor
        viewerCanUpdate
        labels(first: 50) { nodes { id name color } }
        assignees(first: 20) { nodes { id login name avatarUrl } }
        comments(last: 100) { nodes { ...CommentFields } }
        reviews(last: 100) { nodes { ...CommentFields submittedAt state } }
        commits(last: 100) {
          nodes {
            commit {
              id
              messageHeadlineHTML
              committedDate
              author { name avatarUrl user { login name avatarUrl } }
            }
          }
        }
        reviewThreads(first: 100) {
          nodes {
            id
            path
            line
            originalLine
            diffSide
            isResolved
            isOutdated
            comments(first: 100) { nodes { ...CommentFields } }
          }
        }
        latestChecks: statusCheckRollup {
          contexts(first: 100) {
            nodes {
              __typename
              ... on CheckRun { id name status conclusion detailsUrl url }
              ... on StatusContext { id context state targetUrl }
            }
          }
        }
      }
    }
  }
  ${PULL_REQUEST}
  ${COMMENT_FIELDS}
  ${ACTOR}
`;

export const OPTIONS = `
  query Options($owner: String!, $name: String!) {
    repository(owner: $owner, name: $name) {
      labels(first: 100, orderBy: { field: NAME, direction: ASC }) { nodes { id name color } }
      refs(refPrefix: "refs/heads/", first: 100) { nodes { name } }
    }
  }
`;

export const PEOPLE = `
  query People($owner: String!, $name: String!, $after: String) {
    repository(owner: $owner, name: $name) {
      assignableUsers(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes { id login name avatarUrl }
      }
    }
  }
`;

export const VIEWED_FILES = `
  query ViewedFiles($owner: String!, $name: String!, $number: Int!, $after: String) {
    repository(owner: $owner, name: $name) {
      pullRequest(number: $number) {
        files(first: 100, after: $after) {
          pageInfo { hasNextPage endCursor }
          nodes { path viewerViewedState }
        }
      }
    }
  }
`;

export const COMMENT = `
  mutation Comment($input: AddCommentInput!) { addComment(input: $input) { clientMutationId } }
`;

export const REVIEW = `
  mutation Review($input: AddPullRequestReviewInput!) { addPullRequestReview(input: $input) { clientMutationId } }
`;

export const REPLY = `
  mutation Reply($input: AddPullRequestReviewThreadReplyInput!) {
    addPullRequestReviewThreadReply(input: $input) { clientMutationId }
  }
`;

export const RESOLVE_THREAD = `
  mutation ResolveThread($input: ResolveReviewThreadInput!) { resolveReviewThread(input: $input) { clientMutationId } }
`;

export const UNRESOLVE_THREAD = `
  mutation UnresolveThread($input: UnresolveReviewThreadInput!) { unresolveReviewThread(input: $input) { clientMutationId } }
`;

export const UPDATE = `
  mutation Update($input: UpdatePullRequestInput!) { updatePullRequest(input: $input) { clientMutationId } }
`;

export const REQUEST_REVIEWS = `
  mutation RequestReviews($input: RequestReviewsInput!) { requestReviews(input: $input) { clientMutationId } }
`;

export const EDIT_COMMENT = `
  mutation EditComment($input: UpdateIssueCommentInput!) { updateIssueComment(input: $input) { clientMutationId } }
`;

export const EDIT_REVIEW = `
  mutation EditReview($input: UpdatePullRequestReviewInput!) { updatePullRequestReview(input: $input) { clientMutationId } }
`;

export const EDIT_LINE_COMMENT = `
  mutation EditLineComment($input: UpdatePullRequestReviewCommentInput!) {
    updatePullRequestReviewComment(input: $input) { clientMutationId }
  }
`;

export const DELETE_COMMENT = `
  mutation DeleteComment($input: DeleteIssueCommentInput!) { deleteIssueComment(input: $input) { clientMutationId } }
`;

export const DELETE_LINE_COMMENT = `
  mutation DeleteLineComment($input: DeletePullRequestReviewCommentInput!) {
    deletePullRequestReviewComment(input: $input) { clientMutationId }
  }
`;

export const MERGE = `
  mutation Merge($input: MergePullRequestInput!) { mergePullRequest(input: $input) { clientMutationId } }
`;

export const TO_DRAFT = `
  mutation ToDraft($input: ConvertPullRequestToDraftInput!) { convertPullRequestToDraft(input: $input) { clientMutationId } }
`;

export const TO_READY = `
  mutation ToReady($input: MarkPullRequestReadyForReviewInput!) { markPullRequestReadyForReview(input: $input) { clientMutationId } }
`;

export const CLOSE = `
  mutation Close($input: ClosePullRequestInput!) { closePullRequest(input: $input) { clientMutationId } }
`;

export const REOPEN = `
  mutation Reopen($input: ReopenPullRequestInput!) { reopenPullRequest(input: $input) { clientMutationId } }
`;

export const MARK_VIEWED = `
  mutation MarkViewed($input: MarkFileAsViewedInput!) { markFileAsViewed(input: $input) { clientMutationId } }
`;

export const UNMARK_VIEWED = `
  mutation UnmarkViewed($input: UnmarkFileAsViewedInput!) { unmarkFileAsViewed(input: $input) { clientMutationId } }
`;
