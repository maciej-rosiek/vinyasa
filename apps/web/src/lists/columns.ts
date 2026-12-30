import { COLUMN_FIELDS, MAX_COLUMN_PX, MIN_COLUMN_PX, ORDERINGS } from './display.ts';
import type { Column, ColumnField, Display, Ordering } from './display.ts';
import { isNewestFirst } from './ordering.ts';
import { isPropertyField } from './properties.ts';
import type { ListContext } from './properties.ts';

const PROPERTY_WIDTH = 150;
const WIDTHS = {
  status: 150,
  assignee: 160,
  priority: 120,
  due: 120,
  start: 120,
  label: 200,
  project: 190,
  estimate: 90,
  creator: 160,
  created: 110,
  updated: 110,
} as const satisfies Record<(typeof COLUMN_FIELDS)[number], number>;

export type SortDirection = 'ascending' | 'descending';

export function columnOf(field: ColumnField): Column {
  const fixed = COLUMN_FIELDS.find((candidate) => candidate === field);
  return { field, width: fixed ? WIDTHS[fixed] : PROPERTY_WIDTH };
}

export function columnsOf({ columns }: Display, projectId: string | null, hasPriority: boolean): Column[] {
  if (columns !== null) {
    return columns;
  }
  const fields: ColumnField[] = ['assignee', 'due', ...(hasPriority ? ['priority' as const] : []), 'label'];
  return [...fields, ...(projectId === null ? ['project' as const] : [])].map(columnOf);
}

export function availableFields({ properties }: ListContext): ColumnField[] {
  return [...COLUMN_FIELDS, ...properties.keys()];
}

export function toggledColumn(columns: Column[], field: ColumnField): Column[] {
  return columns.some((column) => column.field === field)
    ? columns.filter((column) => column.field !== field)
    : [...columns, columnOf(field)];
}

export function movedColumn(columns: Column[], index: number, step: 1 | -1): Column[] {
  const column = columns[index];
  return column ? columns.toSpliced(index, 1).toSpliced(index + step, 0, column) : columns;
}

export function clampedWidth(width: number): number {
  return Math.round(Math.min(MAX_COLUMN_PX, Math.max(MIN_COLUMN_PX, width)));
}

export function orderingFor(field: ColumnField | 'title'): Ordering | null {
  return isPropertyField(field) ? field : (ORDERINGS.find((candidate) => candidate === field) ?? null);
}

export function sortedBy({ orderBy, isReversed }: Display, ordering: Ordering | null): SortDirection | null {
  if (ordering === null || ordering !== orderBy) {
    return null;
  }
  return isReversed !== isNewestFirst(ordering) ? 'descending' : 'ascending';
}

export function sortingBy(orderBy: Ordering, direction: SortDirection): Pick<Display, 'orderBy' | 'isReversed'> {
  return { orderBy, isReversed: (direction === 'descending') !== isNewestFirst(orderBy) };
}
