import type { Property, PropertyValue, PullRequest, Task } from '@vinyasa/core';
import { byName } from './labels.ts';
import type { Records } from './records.ts';
import { PROGRESS_LABEL, STATUS_LABEL } from './statuses.ts';

const PREFIX = 'property:';

export type PropertyField = `${typeof PREFIX}${string}`;

export interface ListContext {
  projectId: string | null;
  userIds: ReadonlySet<string>;
  properties: ReadonlyMap<PropertyField, Property>;
  keyFields: readonly PropertyField[];
  statusLabel: string;
  pullRequestsOf: ((taskId: string) => readonly PullRequest[]) | null;
}

export function listContextOf(
  records: Records,
  projectId: string | null,
  userIds: ReadonlySet<string>,
  hasPullRequests: boolean,
): ListContext {
  const project = projectId === null ? undefined : records.get('project', projectId);
  const projects = projectId === null ? records.all('project') : project ? [project] : [];
  const keyIds = new Set(projects.flatMap(({ keyPropertyIds = [] }) => keyPropertyIds));
  const properties = propertiesIn(records, projectId);
  const keyFields = [...properties].filter(([, { id }]) => keyIds.has(id)).map(([field]) => field);
  const sharedLabel = keyFields.length > 0 ? PROGRESS_LABEL : STATUS_LABEL;
  return {
    projectId,
    userIds,
    properties,
    keyFields,
    statusLabel: projectId === null ? sharedLabel : (project?.statusLabel ?? STATUS_LABEL),
    pullRequestsOf: hasPullRequests ? (taskId) => records.pullRequestsOf(taskId) : null,
  };
}

export function fieldOf({ id }: Pick<Property, 'id'>): PropertyField {
  return `${PREFIX}${id}`;
}

export function isPropertyField(field: string): field is PropertyField {
  return field.startsWith(PREFIX);
}

function propertiesIn(records: Records, projectId: string | null): Map<PropertyField, Property> {
  const properties =
    projectId === null
      ? records
          .all('project')
          .flatMap((project) => project.properties)
          .toSorted(byName)
      : (records.get('project', projectId)?.properties ?? []);
  return new Map(properties.map((property) => [fieldOf(property), property]));
}

export function isFilled(value: PropertyValue | undefined): value is NonNullable<PropertyValue> {
  return value !== undefined && value !== null && value !== '' && !(Array.isArray(value) && value.length === 0);
}

export function valueOf(task: Task, property: Property): PropertyValue {
  const value = task.properties[property.id];
  return isFilled(value) ? value : null;
}

export function optionIdsOf(task: Task, property: Property): string[] {
  const value = valueOf(task, property);
  const chosen = Array.isArray(value) ? value : value === null ? [] : [String(value)];
  return chosen.filter((id) => property.options.some((option) => option.id === id));
}

export function isGroupable({ type }: Property): boolean {
  return type === 'select' || type === 'multiSelect';
}
