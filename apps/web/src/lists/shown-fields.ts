import type { Property } from '@vinyasa/core';
import { SHOWN_FIELDS } from '@vinyasa/lists';
import type { Display, ListContext, PropertyField, ShownField } from '@vinyasa/lists';

export interface ShownFields {
  shown: ReadonlySet<ShownField>;
  properties: readonly Property[];
  hasKeys: boolean;
}

export function defaultFields({ layout }: Display, { projectId, keyFields }: ListContext, hasPriority: boolean): ShownField[] {
  const fixed = SHOWN_FIELDS.filter((field) => {
    switch (field) {
      case 'priority':
        return hasPriority;
      case 'project':
        return projectId === null;
      case 'parent':
      case 'created':
        return layout !== 'board';
      case 'start':
      case 'creator':
      case 'updated':
        return false;
      default:
        return true;
    }
  });
  return [...fixed, ...keyFields];
}

export function shownFieldsOf(display: Display, context: ListContext, hasPriority: boolean, hasKeys: boolean): ShownFields {
  const shown = new Set(display.fields ?? defaultFields(display, context, hasPriority));
  const ordered = new Set([...context.keyFields, ...context.properties.keys()]);
  const properties = [...ordered].filter((field) => shown.has(field)).flatMap((field) => context.properties.get(field) ?? []);
  return { shown, properties, hasKeys };
}

export function availableShownFields({ projectId, properties, pullRequestsOf }: ListContext): ShownField[] {
  const own: PropertyField[] = [...properties.keys()];
  const isAvailable = (field: ShownField) =>
    (field !== 'project' || projectId === null) && (field !== 'pullRequest' || pullRequestsOf !== null);
  return [...SHOWN_FIELDS.filter(isAvailable), ...own];
}
