import type { Property } from '@vinyasa/core';
import { SHOWN_FIELDS } from './display.ts';
import type { Display, ShownField } from './display.ts';
import type { ListContext, PropertyField } from './properties.ts';

export interface ShownFields {
  shown: ReadonlySet<ShownField>;
  properties: readonly Property[];
  hasKeys: boolean;
}

export function defaultFields({ layout }: Display, { projectId }: ListContext, hasPriority: boolean): ShownField[] {
  return SHOWN_FIELDS.filter((field) => {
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
}

export function shownFieldsOf(display: Display, context: ListContext, hasPriority: boolean, hasKeys: boolean): ShownFields {
  const shown = new Set(display.fields ?? defaultFields(display, context, hasPriority));
  const properties = [...context.properties].filter(([field]) => shown.has(field)).map(([, property]) => property);
  return { shown, properties, hasKeys };
}

export function availableShownFields({ projectId, properties }: ListContext): ShownField[] {
  const own: PropertyField[] = [...properties.keys()];
  return [...SHOWN_FIELDS.filter((field) => field !== 'project' || projectId === null), ...own];
}
