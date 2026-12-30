import { PERSONAL_STATUSES, isClosed } from '@vinyasa/core';
import type { Priority, PropertyValue, Status, StatusKind } from '@vinyasa/core';
import type { SnapshotPlacement, TaskSnapshot } from '../port.ts';
import { priorityOf } from './classification.ts';
import { DONE_STATUS, EMPTY_FIELD_STATUS, ESTIMATE_FIELD, PRIORITY_FIELD, isTaskKey, propertyTypeOf, sectionStatusOf } from './layout.ts';
import type { ProjectLayout } from './layout.ts';
import { readAsanaHtml } from './read-rich-text.ts';
import type { AsanaTask, FieldValue } from './schemas.ts';

export function snapshotOf(task: AsanaTask, layouts: ReadonlyMap<string, ProjectLayout>): TaskSnapshot {
  const own =
    task.memberships.length > 0
      ? task.memberships.flatMap(({ project }) => layouts.get(project.gid) ?? [])
      : inheritedLayouts(task, layouts);
  const placements = task.memberships.map((membership) => placementOf(task, membership, layouts.get(membership.project.gid)));
  const { body, lossless } = readAsanaHtml(task.html_notes);
  return {
    task: {
      id: task.gid,
      key: task.custom_fields.find(isTaskKey)?.display_value ?? null,
      title: task.name,
      statusKind: placements[0]?.statusKind ?? personalStatusOf(task).kind,
      placements,
      priority: taskPriority(task, own),
      estimate: taskEstimate(task, own),
      labelIds: task.tags,
      assigneeId: task.assignee,
      creatorId: task.created_by,
      subscriberIds: task.followers,
      startOn: task.start_on,
      dueOn: task.due_on,
      parentId: task.parent,
      childCount: task.num_subtasks,
      childPosition: null,
      createdAt: task.created_at,
      updatedAt: task.modified_at,
      completedAt: task.completed_at,
      properties: Object.fromEntries(task.custom_fields.map((field) => [field.gid, propertyValueOf(field)])),
      url: task.permalink_url,
    },
    description: { id: task.gid, body, editable: lossless },
  };
}

function inheritedLayouts(task: AsanaTask, layouts: ReadonlyMap<string, ProjectLayout>): ProjectLayout[] {
  const fieldIds = new Set<string | undefined | null>(task.custom_fields.map(({ gid }) => gid));
  return [...layouts.values()].filter(
    ({ priorityField, estimateFieldId }) => fieldIds.has(priorityField?.id) || fieldIds.has(estimateFieldId),
  );
}

function personalStatusOf(task: AsanaTask): { kind: StatusKind } {
  return PERSONAL_STATUSES.find(({ kind }) => isClosed(kind) === task.completed) ?? DONE_STATUS;
}

function placementOf(task: AsanaTask, membership: AsanaTask['memberships'][number], layout: ProjectLayout | undefined): SnapshotPlacement {
  const status = statusWithCompletion(task, statusInProject(task, membership, layout), layout?.project.statuses ?? []);
  return { projectId: membership.project.gid, statusId: status.id, statusName: status.name, statusKind: status.kind, position: null };
}

function statusInProject(task: AsanaTask, { section }: AsanaTask['memberships'][number], layout: ProjectLayout | undefined): Status {
  if (layout?.statusFieldId) {
    const option = task.custom_fields.find(({ gid }) => gid === layout.statusFieldId)?.enum_value;
    return layout.project.statuses.find(({ id }) => id === option) ?? EMPTY_FIELD_STATUS;
  }
  if (section) {
    return sectionStatusOf(section);
  }
  return layout?.project.statuses[0] ?? EMPTY_FIELD_STATUS;
}

function statusWithCompletion(task: AsanaTask, status: Status, statuses: Status[]): Status {
  if (!task.completed || isClosed(status.kind)) {
    return status;
  }
  return statuses.find(({ kind }) => kind === 'completed') ?? DONE_STATUS;
}

function taskPriority(task: AsanaTask, layouts: ProjectLayout[]): Priority {
  for (const { priorityField } of layouts) {
    const option = task.custom_fields.find(({ gid }) => gid === priorityField?.id)?.enum_value;
    const level = priorityField?.levels.find(({ optionId }) => optionId === option);
    if (level) {
      return level.priority;
    }
  }
  const unplaced = layouts.length === 0 ? task.custom_fields.find(({ name }) => PRIORITY_FIELD.test(name)) : undefined;
  return priorityOf(unplaced?.display_value ?? '');
}

function taskEstimate(task: AsanaTask, layouts: ProjectLayout[]): number | null {
  const ids = new Set(layouts.map(({ estimateFieldId }) => estimateFieldId));
  const isEstimate = ({ gid, name }: FieldValue) => (layouts.length === 0 ? ESTIMATE_FIELD.test(name) : ids.has(gid));
  return task.custom_fields.find(isEstimate)?.number_value ?? null;
}

function propertyValueOf(field: FieldValue): PropertyValue {
  switch (propertyTypeOf({ ...field, is_value_read_only: false })) {
    case 'select':
      return field.enum_value;
    case 'multiSelect':
      return field.multi_enum_values;
    case 'number':
      return field.number_value ?? null;
    case 'text':
      return field.text_value;
    case 'date':
      return field.date_value?.date ?? null;
    case 'people':
      return field.people_value;
    case 'readOnly':
      return field.display_value;
  }
}
