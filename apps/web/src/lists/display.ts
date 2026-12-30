import { z } from 'zod';

export const LAYOUTS = ['list', 'board'] as const;
export const GROUPINGS = ['status', 'assignee', 'priority', 'project', 'label', 'none'] as const;
export const ORDERINGS = ['manual', 'priority', 'updated', 'created', 'due', 'title'] as const;
export const CLOSED_CHOICES = ['all', 'week', 'none'] as const;
export const FILTER_FIELDS = ['status', 'assignee', 'priority', 'label', 'project', 'creator', 'due'] as const;

const filterSchema = z.object({ field: z.enum(FILTER_FIELDS), values: z.array(z.string()), isNegated: z.boolean() });

const displaySchema = z.object({
  layout: z.enum(LAYOUTS),
  groupBy: z.enum(GROUPINGS),
  orderBy: z.enum(ORDERINGS),
  closed: z.enum(CLOSED_CHOICES),
  subIssues: z.boolean(),
  emptyGroups: z.boolean(),
  filters: z.array(filterSchema),
});

export type Display = z.infer<typeof displaySchema>;
export type Filter = z.infer<typeof filterSchema>;
export type FilterField = Filter['field'];
export type Grouping = Display['groupBy'];

export const PROJECT_DISPLAY: Display = {
  layout: 'list',
  groupBy: 'status',
  orderBy: 'manual',
  closed: 'week',
  subIssues: true,
  emptyGroups: false,
  filters: [],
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
