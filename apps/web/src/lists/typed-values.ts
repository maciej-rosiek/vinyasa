import { dayLabel, parseDay } from '../ui/dates.ts';
import type { CalendarUnit } from '../ui/dates.ts';
import type { MenuOption } from '../ui/menu.tsx';
import { fieldKind } from './filtering.ts';
import { OVERDUE, TODAY, containing, lastDays, nextDays, period, rangeOf, tokenOf } from './filters.ts';
import type { FilterField, Range } from './filters.ts';
import type { ListContext } from './properties.ts';

const UNITS = ['day', 'week', 'month'] as const;
const DAYS_OF_UNIT: Record<CalendarUnit, number> = { day: 1, week: 7, month: 30 };
const PERIOD_LABELS: Record<CalendarUnit, (offset: number) => string> = {
  day: (offset) => (offset === 0 ? 'Today' : offset > 0 ? 'Tomorrow' : 'Yesterday'),
  week: (offset) => `${relativeName(offset)} week`,
  month: (offset) => `${relativeName(offset)} month`,
};

function relativeName(offset: number): string {
  return offset === 0 ? 'This' : offset > 0 ? 'Next' : 'Last';
}

export function typedValueOptions(field: FilterField, context: ListContext): ((query: string) => MenuOption[]) | undefined {
  switch (fieldKind(field, context)) {
    case 'text':
      return (query) => (query.trim() === '' ? [] : [{ id: containing(query.trim()), label: `Contains "${query.trim()}"` }]);
    case 'number':
      return (query) => optionsOf(typedNumbers(query), labelOfNumber);
    case 'day':
      return (query) => optionsOf(typedDays(query, field === 'created' || field === 'updated' || field === 'completed'), labelOfDay);
    case 'choice':
      return undefined;
  }
}

function optionsOf(values: string[], labelOf: (value: string) => string): MenuOption[] {
  return values.map((id) => ({ id, label: labelOf(id) }));
}

function typedNumbers(query: string): string[] {
  const text = query.replaceAll(' ', '');
  const between = /^(\d+(?:\.\d+)?)(?:-|\.\.)(\d+(?:\.\d+)?)$/.exec(text);
  if (between) {
    const [, from = '', to = ''] = between;
    return [rangeOf({ from, to })];
  }
  const [, before = '', number = '', plus = ''] = /^([<>]?)=?(\d+(?:\.\d+)?)(\+?)$/.exec(text) ?? [];
  if (number === '') {
    return [];
  }
  const [orMore, orLess] = [rangeOf({ from: number, to: '' }), rangeOf({ from: '', to: number })];
  if (before === '' && plus === '') {
    return [number, orMore, orLess];
  }
  return [before === '<' ? orLess : orMore];
}

function typedDays(query: string, isPast: boolean): string[] {
  const text = query.trim().toLowerCase();
  if (text === 'yesterday') {
    return [period('day', -1)];
  }
  const [, name, calendarWord = ''] = /^(this|next|last) ([a-z]+)$/.exec(text) ?? [];
  const calendarUnit = calendarWord === '' ? undefined : unitOf(calendarWord);
  if (name !== undefined && calendarUnit !== undefined) {
    const offset = name === 'this' ? 0 : name === 'next' ? 1 : -1;
    return isPast && offset > 0 ? [] : [period(calendarUnit, offset)];
  }
  const [, direction = '', count, word = ''] = /^(?:in )?(?:the )?(next |last )?(\d+) ?([a-z]*)$/.exec(text) ?? [];
  const unit = unitOf(word);
  if (count !== undefined && unit !== undefined) {
    const days = Number(count) * DAYS_OF_UNIT[unit];
    return [...(direction === 'last ' || isPast ? [] : [nextDays(days)]), ...(direction === 'next ' ? [] : [lastDays(days)])];
  }
  const day = parseDay(text);
  return day === null ? [] : [rangeOf({ from: day, to: day }), rangeOf({ from: day, to: '' }), rangeOf({ from: '', to: day })];
}

function unitOf(word: string): CalendarUnit | undefined {
  return UNITS.find((unit) => `${unit}s`.startsWith(word));
}

export function labelOfTyped(field: FilterField, value: string, context: ListContext): string {
  switch (fieldKind(field, context)) {
    case 'day':
      return labelOfDay(value);
    case 'number':
      return labelOfNumber(value);
    case 'text': {
      const token = tokenOf(value);
      return token.kind === 'text' ? `"${token.text}"` : value;
    }
    case 'choice':
      return 'Unknown value';
  }
}

export function labelOfDay(value: string): string {
  const token = tokenOf(value);
  switch (token.kind) {
    case 'next':
      return `In the next ${token.days} days`;
    case 'last':
      return `In the last ${token.days} days`;
    case 'period':
      return PERIOD_LABELS[token.unit](token.offset);
    case 'range':
      return labelOfRange(token.range, dayLabel, { onlyFrom: (day) => `From ${day}`, onlyTo: (day) => `Until ${day}` });
    default:
      return value === OVERDUE ? 'Overdue' : value === TODAY ? 'Today' : value;
  }
}

function labelOfNumber(value: string): string {
  const token = tokenOf(value);
  return token.kind === 'range'
    ? labelOfRange(token.range, (number) => number, { onlyFrom: (number) => `${number} or more`, onlyTo: (number) => `${number} or less` })
    : value;
}

function labelOfRange(
  { from, to }: Range,
  show: (bound: string) => string,
  { onlyFrom, onlyTo }: { onlyFrom(bound: string): string; onlyTo(bound: string): string },
): string {
  if (from === to) {
    return show(from);
  }
  if (to === '') {
    return onlyFrom(show(from));
  }
  return from === '' ? onlyTo(show(to)) : `${show(from)} to ${show(to)}`;
}
