import type { Priority, PullRequestStage, StatusKind } from '@vinyasa/core';

export const STATUS_KIND_LABEL: Record<StatusKind, string> = {
  triage: 'Triage',
  backlog: 'Backlog',
  unstarted: 'Todo',
  started: 'In progress',
  completed: 'Done',
  canceled: 'Canceled',
};

export const PRIORITY_LABEL: Record<Priority, string> = { 0: 'No priority', 1: 'Urgent', 2: 'High', 3: 'Medium', 4: 'Low' };

export const STAGE_LABEL: Record<PullRequestStage, string> = {
  draft: 'Draft',
  inReview: 'In review',
  changesRequested: 'Changes requested',
  approved: 'Approved',
  merged: 'Merged',
  closed: 'Closed',
};

export function byName(left: { name: string }, right: { name: string }): number {
  return left.name.localeCompare(right.name);
}

export function matches(text: string, query: string): boolean {
  const lower = text.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => lower.includes(word));
}
