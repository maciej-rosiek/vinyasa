import type {
  ChangedFiles,
  CodeComment,
  CodeUser,
  LineComment,
  PullRequest,
  PullRequestAction,
  PullRequestDetails,
  PullRequestOptions,
  PullRequestEvent,
  ReviewThread,
  Reviewer,
} from '@vinyasa/core';

export interface Knowledge {
  me: CodeUser;
  options: PullRequestOptions | null;
}

export function withAction(details: PullRequestDetails, action: PullRequestAction, { me, options }: Knowledge): PullRequestDetails {
  const { pullRequest } = details;
  const withPullRequest = (changes: Partial<PullRequest>) => ({ ...details, pullRequest: { ...pullRequest, ...changes } });
  switch (action.type) {
    case 'comment':
      return { ...details, events: [...details.events, { kind: 'comment', ...newComment(action.body, me) }] };
    case 'review': {
      const { verdict, body, comments } = action;
      const isShown = verdict !== 'comment' || body !== '';
      const review: PullRequestEvent = { kind: 'review', verdict, ...newComment(body, me) };
      return {
        ...details,
        events: isShown ? [...details.events, review] : details.events,
        threads: [...details.threads, ...comments.map((comment) => newThread(comment, me))],
      };
    }
    case 'reply':
      return withThread(details, action.threadId, (thread) => ({ comments: [...thread.comments, newComment(action.body, me)] }));
    case 'resolveThread':
      return withThread(details, action.threadId, () => ({ isResolved: action.on }));
    case 'update':
      return updated(details, action, options);
    case 'requestReviews': {
      const wanted = [...action.userIds, ...action.teamIds, ...action.botIds];
      const known = pullRequest.reviewers.filter(({ id, state }) => state !== 'requested' || wanted.includes(id));
      const added = wanted
        .filter((id) => !known.some((reviewer) => reviewer.id === id && reviewer.state === 'requested'))
        .flatMap((id): Reviewer[] => {
          const person = options?.people.find((candidate) => candidate.id === id);
          return person ? [{ ...person, kind: 'user', state: 'requested' }] : [];
        });
      const isAdded = ({ id }: Reviewer) => added.some((reviewer) => reviewer.id === id);
      return withPullRequest({ reviewers: [...known.filter((reviewer) => !isAdded(reviewer)), ...added] });
    }
    case 'editComment':
      return withComments(details, (comment) =>
        comment.id === action.commentId ? { ...comment, text: action.body, html: htmlOf(action.body) } : comment,
      );
    case 'deleteComment':
      return withComments(details, (comment) => (comment.id === action.commentId ? null : comment));
    case 'setDraft':
      return withPullRequest({ state: action.on ? 'draft' : 'open' });
    case 'setOpen':
      return withPullRequest({ state: action.on ? 'open' : 'closed' });
    case 'merge':
    case 'setViewed':
      return details;
  }
}

export function withViewedFile(changed: ChangedFiles, path: string, isViewed: boolean): ChangedFiles {
  return { ...changed, files: changed.files.map((file) => (file.path === path ? { ...file, isViewed } : file)) };
}

function updated(
  details: PullRequestDetails,
  { title, body, baseBranch, labelIds, assigneeIds }: Extract<PullRequestAction, { type: 'update' }>,
  options: PullRequestOptions | null,
): PullRequestDetails {
  const { pullRequest, labels, assignees } = details;
  const chosen = <T extends { id: string }>(current: T[], known: T[] | undefined, ids: string[] | undefined) =>
    ids === undefined
      ? current
      : [...new Map([...current, ...(known ?? [])].map((item) => [item.id, item])).values()].filter(({ id }) => ids.includes(id));
  return {
    ...details,
    pullRequest: { ...pullRequest, title: title ?? pullRequest.title, baseBranch: baseBranch ?? pullRequest.baseBranch },
    ...(body === undefined ? {} : { text: body, html: htmlOf(body) }),
    labels: chosen(labels, options?.labels, labelIds),
    assignees: chosen(assignees, options?.people, assigneeIds),
  };
}

function withComments(details: PullRequestDetails, change: (comment: CodeComment) => CodeComment | null): PullRequestDetails {
  const changed = <T extends CodeComment>(comment: T): T[] => {
    const next = change(comment);
    return next === null ? [] : [{ ...comment, ...next }];
  };
  return {
    ...details,
    events: details.events.flatMap(changed),
    threads: details.threads
      .map((thread) => ({ ...thread, comments: thread.comments.flatMap(changed) }))
      .filter(({ comments }) => comments.length > 0),
  };
}

function withThread(
  details: PullRequestDetails,
  threadId: string,
  change: (thread: ReviewThread) => Partial<ReviewThread>,
): PullRequestDetails {
  return { ...details, threads: details.threads.map((thread) => (thread.id === threadId ? { ...thread, ...change(thread) } : thread)) };
}

function newThread({ path, line, side, body }: LineComment, me: CodeUser): ReviewThread {
  return { id: `new-${crypto.randomUUID()}`, path, line, side, isResolved: false, isOutdated: false, comments: [newComment(body, me)] };
}

function newComment(body: string, author: CodeUser): CodeComment {
  return {
    id: `new-${crypto.randomUUID()}`,
    author,
    html: htmlOf(body),
    text: body,
    mayEdit: false,
    mayDelete: false,
    createdAt: new Date().toISOString(),
  };
}

function htmlOf(text: string): string {
  const element = document.createElement('p');
  element.textContent = text;
  return text === '' ? '' : element.outerHTML.replaceAll('\n', '<br>');
}
