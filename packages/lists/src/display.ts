import { z } from 'zod';
import { NO_FILTER, storedFilterSchema } from './filters.ts';

export const LAYOUTS = ['list', 'table', 'board'] as const;
export const GROUPINGS = ['status', 'assignee', 'priority', 'project', 'label', 'due', 'none'] as const;
export const ORDERINGS = ['manual', 'priority', 'updated', 'created', 'due', 'title', 'status', 'assignee', 'start', 'estimate'] as const;
export const SUB_ISSUE_CHOICES = ['nested', 'flat', 'hidden'] as const;
export const CLOSED_CHOICES = ['all', 'week', 'none'] as const;
export const COLUMN_FIELDS = [
  'status',
  'assignee',
  'priority',
  'due',
  'start',
  'label',
  'project',
  'estimate',
  'pullRequest',
  'creator',
  'created',
  'updated',
] as const;

export const SHOWN_FIELDS = [
  'key',
  'priority',
  'assignee',
  'due',
  'label',
  'project',
  'estimate',
  'pullRequest',
  'parent',
  'subIssues',
  'start',
  'creator',
  'created',
  'updated',
] as const;

export const MIN_COLUMN_PX = 60;
export const MAX_COLUMN_PX = 800;
export const MIN_TITLE_PX = 160;
export const MAX_TITLE_PX = 1600;

const propertyField = z.templateLiteral(['property:', z.string()]);
const groupingSchema = z.union([z.enum(GROUPINGS), propertyField]);
const orderingSchema = z.union([z.enum(ORDERINGS), propertyField]);
const shownFieldSchema = z.union([z.enum(SHOWN_FIELDS), propertyField]);
const columnSchema = z.object({
  field: z.union([z.enum(COLUMN_FIELDS), propertyField]),
  width: z.number().min(MIN_COLUMN_PX).max(MAX_COLUMN_PX),
});

const displaySchema = z.object({
  layout: z.enum(LAYOUTS),
  groupBy: groupingSchema,
  subGroupBy: groupingSchema.default('none'),
  orderBy: orderingSchema,
  isReversed: z.boolean().default(false),
  thenBy: orderingSchema.nullable().default(null),
  isThenReversed: z.boolean().default(false),
  closed: z.enum(CLOSED_CHOICES),
  subIssues: z.union([z.enum(SUB_ISSUE_CHOICES), z.boolean().transform((isShown) => (isShown ? 'nested' : 'hidden'))]),
  expandsSubIssues: z.boolean().default(false),
  emptyGroups: z.boolean(),
  filters: storedFilterSchema,
  columns: z.array(columnSchema).nullable().default(null),
  titleWidth: z.number().min(MIN_TITLE_PX).max(MAX_TITLE_PX).nullable().default(null),
  fields: z.array(shownFieldSchema).nullable().default(null),
});

export type Display = z.infer<typeof displaySchema>;
export type Grouping = Display['groupBy'];
export type Ordering = Display['orderBy'];
export type Column = z.infer<typeof columnSchema>;
export type ColumnField = Column['field'];
export type ShownField = z.infer<typeof shownFieldSchema>;

export const PROJECT_DISPLAY: Display = {
  layout: 'list',
  groupBy: 'status',
  subGroupBy: 'none',
  orderBy: 'manual',
  isReversed: false,
  thenBy: null,
  isThenReversed: false,
  closed: 'week',
  subIssues: 'nested',
  expandsSubIssues: false,
  emptyGroups: false,
  filters: NO_FILTER,
  columns: null,
  titleWidth: null,
  fields: null,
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
