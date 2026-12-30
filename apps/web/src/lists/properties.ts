import type { Property, PropertyValue, Task } from '@vinyasa/core';
import type { Store } from '../replica/index.ts';
import { byName } from '../tasks/actions.ts';

const PREFIX = 'property:';

export type PropertyField = `${typeof PREFIX}${string}`;

export interface ListContext {
  projectId: string | null;
  userId: string;
  properties: ReadonlyMap<PropertyField, Property>;
}

export function fieldOf({ id }: Property): PropertyField {
  return `${PREFIX}${id}`;
}

export function isPropertyField(field: string): field is PropertyField {
  return field.startsWith(PREFIX);
}

export function propertiesIn(store: Store, projectId: string | null): Map<PropertyField, Property> {
  const properties =
    projectId === null
      ? store
          .all('project')
          .flatMap((project) => project.properties)
          .toSorted(byName)
      : (store.get('project', projectId)?.properties ?? []);
  return new Map(properties.map((property) => [fieldOf(property), property]));
}

export function valueOf(task: Task, property: Property): PropertyValue {
  const value = task.properties[property.id] ?? null;
  return value === '' || (Array.isArray(value) && value.length === 0) ? null : value;
}

export function optionIdsOf(task: Task, property: Property): string[] {
  const value = valueOf(task, property);
  const chosen = Array.isArray(value) ? value : value === null ? [] : [String(value)];
  return chosen.filter((id) => property.options.some((option) => option.id === id));
}

export function isGroupable({ type }: Property): boolean {
  return type === 'select' || type === 'multiSelect';
}
