import { z } from 'zod';

export const LAYOUTS = ['list', 'table', 'board'] as const;
export const GROUPINGS = ['status', 'assignee', 'priority', 'project', 'label', 'none'] as const;
export const ORDERINGS = ['manual', 'priority', 'updated', 'created', 'due', 'title', 'status', 'assignee', 'start', 'estimate'] as const;
export const CLOSED_CHOICES = ['all', 'week', 'none'] as const;
export const FILTER_FIELDS = ['status', 'assignee', 'priority', 'label', 'project', 'creator', 'due'] as const;
export const COLUMN_FIELDS = [
  'status',
  'assignee',
  'priority',
  'due',
  'start',
  'label',
  'project',
  'estimate',
  'creator',
  'created',
  'updated',
] as const;

export const MIN_COLUMN_PX = 60;
export const MAX_COLUMN_PX = 800;

const propertyField = z.templateLiteral(['property:', z.string()]);
const filterSchema = z.object({
  field: z.union([z.enum(FILTER_FIELDS), propertyField]),
  values: z.array(z.string()),
  isNegated: z.boolean(),
});
const columnSchema = z.object({
  field: z.union([z.enum(COLUMN_FIELDS), propertyField]),
  width: z.number().min(MIN_COLUMN_PX).max(MAX_COLUMN_PX),
});

const displaySchema = z.object({
  layout: z.enum(LAYOUTS),
  groupBy: z.union([z.enum(GROUPINGS), propertyField]),
  orderBy: z.union([z.enum(ORDERINGS), propertyField]),
  isReversed: z.boolean().default(false),
  closed: z.enum(CLOSED_CHOICES),
  subIssues: z.boolean(),
  emptyGroups: z.boolean(),
  filters: z.array(filterSchema),
  columns: z.array(columnSchema).nullable().default(null),
});

export type Display = z.infer<typeof displaySchema>;
export type Filter = z.infer<typeof filterSchema>;
export type FilterField = Filter['field'];
export type Grouping = Display['groupBy'];
export type Ordering = Display['orderBy'];
export type Column = z.infer<typeof columnSchema>;
export type ColumnField = Column['field'];

export const PROJECT_DISPLAY: Display = {
  layout: 'list',
  groupBy: 'status',
  orderBy: 'manual',
  isReversed: false,
  closed: 'week',
  subIssues: true,
  emptyGroups: false,
  filters: [],
  columns: null,
};

export const PERSONAL_DISPLAY: Display = { ...PROJECT_DISPLAY, orderBy: 'priority' };

export function parseDisplay(stored: string | null, fallback: Display): Display {
  if (stored === null) {
    return fallback;
  }
  try {
    return displaySchema.catch(fallback).parse(JSON.parse(stored));
  } catch {
    return fallback;
  }
}

export function isDefaultDisplay(display: Display, fallback: Display): boolean {
  return JSON.stringify(display) === JSON.stringify(fallback);
}
