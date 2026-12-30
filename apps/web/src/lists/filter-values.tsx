import type { Property } from '@vinyasa/core';
import { CircleCheck, CircleDashed, SlidersHorizontal, UserRound } from 'lucide-react';
import { Dot, priorityOptions, statusOptions, useLabelOptions, useProjectOptions, useUserOptions } from '../pickers/options.tsx';
import { useQuery } from '../replica/index.ts';
import { KIND_ORDER } from '../tasks/statuses.ts';
import { dayLabel, parseDay } from '../ui/dates.ts';
import { STATUS_KIND_LABEL, StatusIcon } from '../ui/icons.tsx';
import type { MenuOption } from '../ui/menu.tsx';
import { fieldKind } from './filtering.ts';
import { ANY, CLOSED, ME, NONE, OPEN, OVERDUE, TODAY, containing, lastDays, nextDays, rangeOf, tokenOf } from './filters.ts';
import type { FilterField, Range } from './filters.ts';
import type { ListContext } from './properties.ts';

export const CUSTOM_RANGE = 'custom';

const ME_OPTION: MenuOption = { id: ME, label: 'Me', hint: 'the person viewing', keywords: 'me mine', icon: <UserRound size={14} /> };
const CUSTOM_OPTION: MenuOption = { id: CUSTOM_RANGE, label: 'Custom range...', icon: <SlidersHorizontal size={14} />, separated: true };
const DAYS_OF_UNIT = { d: 1, w: 7, m: 30 };

export function useValueOptions(context: ListContext): (field: FilterField) => MenuOption[] {
  const { projectId, properties } = context;
  const statuses = useQuery(['project'], (store) => (projectId === null ? null : (store.get('project', projectId)?.statuses ?? [])), [
    projectId,
  ]);
  const users = useUserOptions(undefined);
  const people = users.filter(({ id }) => id !== NONE);
  const labels = useLabelOptions([]);
  const projects = useProjectOptions([], { withNone: true });
  return (field) => {
    switch (field) {
      case 'status':
        return [
          { id: OPEN, label: 'Any open status', keywords: 'not completed', icon: <CircleDashed size={14} /> },
          { id: CLOSED, label: 'Any completed status', keywords: 'done closed', icon: <CircleCheck size={14} /> },
          ...(statuses === null
            ? KIND_ORDER.map((kind) => ({ id: kind, label: STATUS_KIND_LABEL[kind], icon: <StatusIcon kind={kind} /> }))
            : statusOptions(statuses, null)
          ).map((option, index) => ({ ...option, hint: undefined, separated: index === 0 })),
        ];
      case 'assignee':
        return [ME_OPTION, ...users];
      case 'creator':
        return [ME_OPTION, ...people];
      case 'priority':
        return priorityOptions(null);
      case 'label':
        return [...labels, { id: NONE, label: 'No label', icon: <Dot color="var(--line-strong)" /> }];
      case 'project':
        return projects.map(({ checked: _checked, ...project }) => project);
      case 'due':
      case 'start':
        return [
          ...dayOptions([OVERDUE, TODAY, nextDays(7), nextDays(30), lastDays(30)], field === 'due'),
          ...presence('Has a date', 'No date'),
        ];
      case 'created':
      case 'updated':
      case 'completed':
        return dayOptions([TODAY, lastDays(7), lastDays(14), lastDays(30), lastDays(90)], false);
      case 'estimate':
        return [
          ...['1', '2', '3', '5', '8'].map((points) => ({ id: points, label: points })),
          CUSTOM_OPTION,
          ...presence('Has an estimate', 'No estimate'),
        ];
      case 'title':
        return [];
      default:
        return propertyValueOptions(properties.get(field), people);
    }
  };
}

function dayOptions(values: string[], hasOverdue: boolean): MenuOption[] {
  return [
    ...values.filter((value) => hasOverdue || value !== OVERDUE).map((value) => ({ id: value, label: labelOfDay(value) })),
    CUSTOM_OPTION,
  ];
}

function presence(anyLabel: string, noneLabel: string): MenuOption[] {
  return [
    { id: ANY, label: anyLabel, separated: true },
    { id: NONE, label: noneLabel },
  ];
}

function propertyValueOptions(property: Property | undefined, people: MenuOption[]): MenuOption[] {
  const hasValue = presence('Has a value', 'Empty');
  switch (property?.type) {
    case 'select':
    case 'multiSelect':
      return [...property.options.map(({ id, name, color }) => ({ id, label: name, icon: <Dot color={color} /> })), ...hasValue];
    case 'people':
      return [ME_OPTION, ...people, ...hasValue];
    case 'date':
      return [...dayOptions([OVERDUE, TODAY, nextDays(7), nextDays(30), lastDays(30)], true), ...presence('Has a date', 'No date')];
    case 'number':
      return [CUSTOM_OPTION, ...hasValue];
    default:
      return hasValue;
  }
}

export function typedValueOptions(field: FilterField, context: ListContext): ((query: string) => MenuOption[]) | undefined {
  switch (fieldKind(field, context)) {
    case 'text':
      return (query) => (query.trim() === '' ? [] : [{ id: containing(query.trim()), label: `Contains "${query.trim()}"` }]);
    case 'number':
      return (query) => {
        const number = query.trim();
        return number === '' || !Number.isFinite(Number(number))
          ? []
          : [number, rangeOf({ from: number, to: '' }), rangeOf({ from: '', to: number })].map((id) => ({ id, label: labelOfNumber(id) }));
      };
    case 'day':
      return typedDays;
    case 'choice':
      return undefined;
  }
}

function typedDays(query: string): MenuOption[] {
  const text = query.trim().toLowerCase();
  const period = /^(?:in )?(?:the )?(next |last )?(\d+) ?([dwm])?[a-z]*$/.exec(text);
  if (period) {
    const [, direction = '', count = '0', unit] = period;
    const days = Number(count) * (unit === 'w' || unit === 'm' ? DAYS_OF_UNIT[unit] : 1);
    return [...(direction === 'last ' ? [] : [nextDays(days)]), ...(direction === 'next ' ? [] : [lastDays(days)])].map((id) => ({
      id,
      label: labelOfDay(id),
    }));
  }
  const day = parseDay(text);
  return day === null
    ? []
    : [rangeOf({ from: day, to: day }), rangeOf({ from: day, to: '' }), rangeOf({ from: '', to: day })].map((id) => ({
        id,
        label: labelOfDay(id),
      }));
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

function labelOfDay(value: string): string {
  const token = tokenOf(value);
  switch (token.kind) {
    case 'next':
      return `In the next ${token.days} days`;
    case 'last':
      return `In the last ${token.days} days`;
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
