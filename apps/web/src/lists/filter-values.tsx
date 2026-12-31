import { PULL_REQUEST_STAGES } from '@vinyasa/core';
import type { Property } from '@vinyasa/core';
import {
  ANY,
  CLOSED,
  KIND_ORDER,
  ME,
  NONE,
  OPEN,
  OVERDUE,
  STAGE_LABEL,
  STATUS_KIND_LABEL,
  TODAY,
  lastDays,
  nextDays,
} from '@vinyasa/lists';
import type { FilterField, ListContext } from '@vinyasa/lists';
import { CircleCheck, CircleDashed, SlidersHorizontal, UserRound } from 'lucide-react';
import { Dot, priorityOptions, statusOptions, useLabelOptions, useProjectOptions, useUserOptions } from '../pickers/options.tsx';
import { useQuery } from '../replica/index.ts';
import { StageIcon } from '../reviews/stage-icon.tsx';
import { StatusIcon } from '../ui/icons.tsx';
import type { MenuOption } from '../ui/menu.tsx';
import { labelOfDay } from './typed-values.ts';

export const CUSTOM_RANGE = 'custom';

const ME_OPTION: MenuOption = { id: ME, label: 'Me', hint: 'the person viewing', keywords: 'me mine', icon: <UserRound size={14} /> };
const CUSTOM_OPTION: MenuOption = { id: CUSTOM_RANGE, label: 'Custom range...', icon: <SlidersHorizontal size={14} />, separated: true };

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
      case 'pullRequest':
        return [
          ...PULL_REQUEST_STAGES.map((stage) => ({ id: stage, label: STAGE_LABEL[stage], icon: <StageIcon stage={stage} /> })),
          ...presence('Has a pull request', 'No pull request'),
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
