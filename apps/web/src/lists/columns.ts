import {
  COLUMN_FIELDS,
  MAX_COLUMN_PX,
  MAX_TITLE_PX,
  MIN_COLUMN_PX,
  MIN_TITLE_PX,
  ORDERINGS,
  isNewestFirst,
  isPropertyField,
} from '@vinyasa/lists';
import type { Column, ColumnField, Display, ListContext, Ordering } from '@vinyasa/lists';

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
  pullRequest: 130,
  creator: 160,
  created: 110,
  updated: 110,
} as const satisfies Record<(typeof COLUMN_FIELDS)[number], number>;

export type SortDirection = 'ascending' | 'descending';

export function columnOf(field: ColumnField): Column {
  const fixed = COLUMN_FIELDS.find((candidate) => candidate === field);
  return { field, width: fixed ? WIDTHS[fixed] : PROPERTY_WIDTH };
}

export function columnsOf({ columns }: Display, { projectId, keyFields }: ListContext, hasPriority: boolean): Column[] {
  if (columns !== null) {
    return columns;
  }
  const keyColumns = projectId !== null || keyFields.length === 1 ? keyFields : [];
  const fields: ColumnField[] = [...keyColumns, 'assignee', 'due', ...(hasPriority ? ['priority' as const] : []), 'label'];
  return [...fields, ...(projectId === null ? ['project' as const] : [])].map(columnOf);
}

export function availableFields({ properties, pullRequestsOf }: ListContext): ColumnField[] {
  return [...COLUMN_FIELDS.filter((field) => field !== 'pullRequest' || pullRequestsOf !== null), ...properties.keys()];
}

export function toggledColumn(columns: Column[], field: ColumnField): Column[] {
  return columns.some((column) => column.field === field)
    ? columns.filter((column) => column.field !== field)
    : [...columns, columnOf(field)];
}

export function movedColumn(columns: Column[], from: number, to: number): Column[] {
  const column = columns[from];
  return column ? columns.toSpliced(from, 1).toSpliced(to, 0, column) : columns;
}

export function clampedWidth(width: number): number {
  return Math.round(Math.min(MAX_COLUMN_PX, Math.max(MIN_COLUMN_PX, width)));
}

export function clampedTitleWidth(width: number): number {
  return Math.round(Math.min(MAX_TITLE_PX, Math.max(MIN_TITLE_PX, width)));
}

export function orderingFor(field: ColumnField | 'title'): Ordering | null {
  return isPropertyField(field) ? field : (ORDERINGS.find((candidate) => candidate === field) ?? null);
}

export function sortedBy(
  { orderBy, isReversed }: Pick<Display, 'orderBy' | 'isReversed'>,
  ordering: Ordering | null,
): SortDirection | null {
  if (ordering === null || ordering !== orderBy) {
    return null;
  }
  return isReversed !== isNewestFirst(ordering) ? 'descending' : 'ascending';
}

export function sortingBy(orderBy: Ordering, direction: SortDirection): Pick<Display, 'orderBy' | 'isReversed'> {
  return { orderBy, isReversed: (direction === 'descending') !== isNewestFirst(orderBy) };
}

export function directionLabel(ordering: Ordering, direction: SortDirection, context: ListContext): string {
  const [ascending, descending] = directionLabels(ordering, context);
  return direction === 'ascending' ? ascending : descending;
}

type DirectionLabels = [ascending: string, descending: string];

const DATES: DirectionLabels = ['Earliest first', 'Latest first'];
const NAMES: DirectionLabels = ['A to Z', 'Z to A'];
const NUMBERS: DirectionLabels = ['Lowest first', 'Highest first'];

function directionLabels(ordering: Ordering, { properties, statusLabel }: ListContext): DirectionLabels {
  switch (ordering) {
    case 'due':
    case 'start':
    case 'created':
    case 'updated':
      return DATES;
    case 'title':
    case 'assignee':
      return NAMES;
    case 'priority':
      return ['Urgent first', 'Low first'];
    case 'estimate':
      return NUMBERS;
    case 'status':
    case 'manual':
      return [`First ${statusLabel.toLowerCase()} first`, `Last ${statusLabel.toLowerCase()} first`];
    default:
      switch (properties.get(ordering)?.type) {
        case 'date':
          return DATES;
        case 'number':
          return NUMBERS;
        case 'select':
        case 'multiSelect':
          return ['First option first', 'Last option first'];
        default:
          return NAMES;
      }
  }
}
