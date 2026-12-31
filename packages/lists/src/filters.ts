import { z } from 'zod';
import type { CalendarUnit } from './dates.ts';

export const FILTER_FIELDS = [
  'status',
  'assignee',
  'priority',
  'label',
  'project',
  'due',
  'pullRequest',
  'title',
  'estimate',
  'creator',
  'start',
  'created',
  'updated',
  'completed',
] as const;
export const OPERATORS = ['is', 'isNot', 'hasAll'] as const;
export const MATCHES = ['all', 'any'] as const;

const conditionSchema = z.object({
  field: z.union([z.enum(FILTER_FIELDS), z.templateLiteral(['property:', z.string()])]),
  operator: z.enum(OPERATORS),
  values: z.array(z.string()),
});
const groupSchema = z.object({ conditions: z.array(conditionSchema) });
const filterSchema = z.object({ match: z.enum(MATCHES), rules: z.array(z.union([conditionSchema, groupSchema])) });

const legacyFiltersSchema = z.array(z.object({ field: conditionSchema.shape.field, values: z.array(z.string()), isNegated: z.boolean() }));

export const storedFilterSchema = z.union([
  filterSchema,
  legacyFiltersSchema.transform((filters): Filter => ({
    match: 'all',
    rules: filters.map(({ field, values, isNegated }) => ({
      field,
      operator: isNegated ? 'isNot' : 'is',
      values: values.map((value) => (value === 'week' ? nextDays(7) : value)),
    })),
  })),
]);

export type Condition = z.infer<typeof conditionSchema>;
export type ConditionGroup = z.infer<typeof groupSchema>;
export type Filter = z.infer<typeof filterSchema>;
export type Rule = Filter['rules'][number];
export type FilterField = Condition['field'];
export type Operator = Condition['operator'];
export type Match = Filter['match'];

export const NO_FILTER: Filter = { match: 'all', rules: [] };

export const ME = 'me';
export const ANY = 'any';
export const NONE = 'none';
export const OPEN = 'open';
export const CLOSED = 'closed';
export const OVERDUE = 'overdue';
export const TODAY = 'today';

const NEXT = 'next:';
const LAST = 'last:';
const PERIOD = 'period:';
const RANGE = 'range:';
const TEXT = 'text:';
const RANGE_SEPARATOR = '..';

export interface Range {
  from: string;
  to: string;
}

export type Token =
  | { kind: 'next'; days: number }
  | { kind: 'last'; days: number }
  | { kind: 'period'; unit: CalendarUnit; offset: number }
  | { kind: 'range'; range: Range }
  | { kind: 'text'; text: string }
  | { kind: 'value'; value: string };

export function nextDays(days: number): string {
  return `${NEXT}${days}`;
}

export function lastDays(days: number): string {
  return `${LAST}${days}`;
}

export function period(unit: CalendarUnit, offset: number): string {
  return `${PERIOD}${unit}:${offset}`;
}

export function rangeOf({ from, to }: Range): string {
  return `${RANGE}${from}${RANGE_SEPARATOR}${to}`;
}

export function containing(text: string): string {
  return `${TEXT}${text}`;
}

export function tokenOf(value: string): Token {
  if (value.startsWith(NEXT)) {
    return { kind: 'next', days: Number(value.slice(NEXT.length)) };
  }
  if (value.startsWith(LAST)) {
    return { kind: 'last', days: Number(value.slice(LAST.length)) };
  }
  if (value.startsWith(PERIOD)) {
    const [unit, offset] = value.slice(PERIOD.length).split(':');
    return { kind: 'period', unit: unit === 'week' || unit === 'month' ? unit : 'day', offset: Number(offset) };
  }
  if (value.startsWith(RANGE)) {
    const [from = '', to = ''] = value.slice(RANGE.length).split(RANGE_SEPARATOR);
    return { kind: 'range', range: { from, to } };
  }
  return value.startsWith(TEXT) ? { kind: 'text', text: value.slice(TEXT.length) } : { kind: 'value', value };
}

export function hasOpenEnd(value: string): boolean {
  const token = tokenOf(value);
  return token.kind === 'range' && (token.range.from === '' || token.range.to === '');
}

export function isGroup(rule: Rule): rule is ConditionGroup {
  return 'conditions' in rule;
}

export function conditionsIn({ rules }: Filter): Condition[] {
  return rules.flatMap(conditionsOf);
}

export function otherMatch(match: Match): Match {
  return match === 'all' ? 'any' : 'all';
}

function withoutEmptyRules({ match, rules }: Filter): Filter {
  return {
    match,
    rules: rules
      .map((rule) => (isGroup(rule) ? { conditions: rule.conditions.filter(({ values }) => values.length > 0) } : rule))
      .filter((rule) => (isGroup(rule) ? rule.conditions.length > 0 : rule.values.length > 0)),
  };
}

export type Place = { kind: 'top' } | { kind: 'newGroup' } | { kind: 'group'; index: number };

export function addedCondition(filter: Filter, place: Place, condition: Condition, mayExtend: boolean): Filter {
  const added = (conditions: Condition[]): Condition[] => [...conditions, condition];
  const extended = ({ field, operator, values }: Condition): Condition => ({
    field,
    operator,
    values: [...new Set([...values, ...condition.values])],
  });
  const canExtend = (rule: Rule): rule is Condition =>
    mayExtend && !isGroup(rule) && rule.field === condition.field && rule.operator === condition.operator;
  const { match, rules } = filter;
  switch (place.kind) {
    case 'newGroup':
      return withoutEmptyRules({ match, rules: [...rules, { conditions: [condition] }] });
    case 'group':
      return withoutEmptyRules({
        match,
        rules: rules.map((rule, index) => {
          if (index !== place.index || !isGroup(rule)) {
            return rule;
          }
          const known = rule.conditions.findIndex(canExtend);
          const conditions = rule.conditions.map((own, position) => (position === known ? extended(own) : own));
          return { conditions: known < 0 ? added(conditions) : conditions };
        }),
      });
    case 'top': {
      const known = rules.findIndex(canExtend);
      return withoutEmptyRules({
        match,
        rules: known < 0 ? [...rules, condition] : rules.map((rule, index) => (index === known && canExtend(rule) ? extended(rule) : rule)),
      });
    }
  }
}

export function replacedRule({ match, rules }: Filter, index: number, rule: Rule): Filter {
  return withoutEmptyRules({ match, rules: rules.with(index, rule) });
}

export function withOtherJoiner(filter: Filter, index: number): Filter {
  const { match, rules } = filter;
  if (!rules.some(isGroup)) {
    const conditions = conditionsIn(filter);
    return simplified({ match: otherMatch(match), rules: [conditions.slice(0, index), conditions.slice(index)].map(asRule) });
  }
  const joined = asRule(rules.slice(index - 1, index + 1).flatMap(conditionsOf));
  return simplified({ match, rules: rules.toSpliced(index - 1, 2, joined) });
}

export function withOtherJoinerInGroup({ match, rules }: Filter, index: number, position: number): Filter {
  const conditions = rules.slice(index, index + 1).flatMap(conditionsOf);
  const parts = [conditions.slice(0, position), conditions.slice(position)].map(asRule);
  return simplified({ match, rules: rules.toSpliced(index, 1, ...parts) });
}

function conditionsOf(rule: Rule): Condition[] {
  return isGroup(rule) ? rule.conditions : [rule];
}

function asRule(conditions: Condition[]): Rule {
  const [first, ...others] = conditions;
  return first && others.length === 0 ? first : { conditions };
}

function simplified(filter: Filter): Filter {
  const [only, ...others] = filter.rules;
  return only && others.length === 0 && isGroup(only) ? { match: otherMatch(filter.match), rules: only.conditions } : filter;
}
