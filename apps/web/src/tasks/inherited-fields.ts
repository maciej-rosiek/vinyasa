import type { Property, Task } from '@vinyasa/core';
import { MAX_DEPTH } from '../lists/trees.ts';
import type { Store } from '../replica/index.ts';

export function fieldProjectIds(store: Store, task: Task): string[] {
  let source: Task | undefined = task;
  for (let depth = 0; source && depth < MAX_DEPTH; depth += 1) {
    if (source.placements.length > 0) {
      return source.placements.map(({ projectId }) => projectId);
    }
    source = source.parentId === null ? undefined : store.get('task', source.parentId);
  }
  return [];
}

export function fieldsOf(store: Store, task: Task): Property[] {
  const projects = fieldProjectIds(store, task).flatMap((id) => store.get('project', id) ?? []);
  const inheritedStatus = task.placements.length === 0 ? projects.flatMap(({ statusField }) => statusField ?? []) : [];
  const all = [...inheritedStatus, ...projects.flatMap(({ properties }) => properties)];
  return all.filter(({ id }, index) => all.findIndex((property) => property.id === id) === index);
}
