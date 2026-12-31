import type { Property, Task } from '@vinyasa/core';
import { MAX_DEPTH } from './nesting.ts';
import type { Records } from './records.ts';
import { PROGRESS_LABEL, STATUS_LABEL, primaryProjectId } from './statuses.ts';

export function fieldProjectIds(records: Records, task: Task): string[] {
  let source: Task | undefined = task;
  for (let depth = 0; source && depth < MAX_DEPTH; depth += 1) {
    if (source.placements.length > 0) {
      return source.placements.map(({ projectId }) => projectId);
    }
    source = source.parentId === null ? undefined : records.get('task', source.parentId);
  }
  return [];
}

export function fieldsOf(records: Records, task: Task): Property[] {
  const projects = fieldProjectIds(records, task).flatMap((id) => records.get('project', id) ?? []);
  const inheritedStatus = task.placements.length === 0 ? projects.flatMap(({ statusField }) => statusField ?? []) : [];
  const all = [...inheritedStatus, ...projects.flatMap(({ properties }) => properties)];
  return all.filter(({ id }, index) => all.findIndex((property) => property.id === id) === index);
}

export function hasField(records: Records, task: Task, propertyId: string): boolean {
  const isInherited = task.placements.length === 0;
  return fieldProjectIds(records, task).some((projectId) => {
    const project = records.get('project', projectId);
    return project?.properties.some(({ id }) => id === propertyId) === true || (isInherited && project?.statusField?.id === propertyId);
  });
}

export function keyPropertiesOf(records: Records, tasks: readonly Task[]): Property[] {
  const projectIds = new Set(tasks.flatMap((task) => fieldProjectIds(records, task)));
  const found = [...projectIds].flatMap((projectId) => {
    const { properties = [], keyPropertyIds = [] } = records.get('project', projectId) ?? {};
    return properties.filter(({ id }) => keyPropertyIds.includes(id));
  });
  return [...new Map(found.map((property) => [property.id, property])).values()];
}

export function statusLabelOf(records: Records, task: Task, projectId: string | null = primaryProjectId(task)): string {
  if (projectId !== null && task.placements.some((placement) => placement.projectId === projectId)) {
    return records.get('project', projectId)?.statusLabel ?? STATUS_LABEL;
  }
  return keyPropertiesOf(records, [task]).length > 0 ? PROGRESS_LABEL : STATUS_LABEL;
}

export function commonStatusLabel(records: Records, tasks: readonly Task[], projectId?: string | null): string {
  const labels = new Set(tasks.map((task) => statusLabelOf(records, task, projectId)));
  const [first = STATUS_LABEL] = labels;
  return labels.size === 1 ? first : PROGRESS_LABEL;
}
