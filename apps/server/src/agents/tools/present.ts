import { stageOf } from '@vinyasa/core';
import type { Property, PropertyValue, PullRequest, Task } from '@vinyasa/core';
import { PRIORITY_LABEL, STAGE_LABEL, fieldsOf, keyPropertiesOf, statusOf, valueOf } from '@vinyasa/lists';
import type { Records } from '@vinyasa/lists';

export function summaryOf(records: Records, task: Task, projectId?: string) {
  const userName = (id: string | null) => (id === null ? undefined : (records.get('user', id)?.name ?? id));
  const keyFields = filledFields(records, task, keyPropertiesOf(records, [task]));
  return withoutEmpty({
    id: task.id,
    key: task.key ?? undefined,
    title: task.title,
    status: statusOf(task, projectId).name,
    keyFields: Object.keys(keyFields).length === 0 ? undefined : keyFields,
    assignee: userName(task.assigneeId),
    priority: task.priority === 0 ? undefined : PRIORITY_LABEL[task.priority],
    estimate: task.estimate ?? undefined,
    start: task.startOn ?? undefined,
    due: task.dueOn ?? undefined,
    labels: task.labelIds.map((id) => records.get('label', id)?.name ?? id),
    projects: task.placements.map((placement) => records.get('project', placement.projectId)?.name ?? placement.projectId),
    parent: task.parentId ?? undefined,
    subIssues: task.childCount === 0 ? undefined : task.childCount,
  });
}

export function pullRequestOf(pullRequest: PullRequest) {
  const { repository, number, title, url, author, branch, checks, reviewers } = pullRequest;
  return withoutEmpty({
    reference: `${repository}#${number}`,
    title,
    status: STAGE_LABEL[stageOf(pullRequest)],
    checks,
    author: author.name,
    branch,
    waitingForReviewOf: reviewers.filter(({ state }) => state === 'requested').map(({ name }) => name),
    url,
  });
}

export function filledFields(records: Records, task: Task, fields = fieldsOf(records, task)): Record<string, unknown> {
  return Object.fromEntries(
    fields.flatMap((property) => {
      const value = valueOf(task, property);
      return value === null ? [] : [[property.name, readableValue(records, property, value)]];
    }),
  );
}

export function withoutEmpty<T extends Record<string, unknown>>(values: T): Partial<T> {
  const isFilled = (value: unknown) => value !== undefined && value !== null && !(Array.isArray(value) && value.length === 0);
  const filled: Partial<T> = { ...values };
  for (const key in filled) {
    if (!isFilled(filled[key])) {
      delete filled[key];
    }
  }
  return filled;
}

function readableValue(records: Records, { type, options }: Property, value: PropertyValue): unknown {
  const nameOf = (id: string) =>
    type === 'people' ? (records.get('user', id)?.name ?? id) : (options.find((option) => option.id === id)?.name ?? id);
  if (Array.isArray(value)) {
    return value.map(nameOf);
  }
  return typeof value === 'string' ? nameOf(value) : value;
}
