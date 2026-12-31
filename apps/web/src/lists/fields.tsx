import type { PropertyType } from '@vinyasa/core';
import { isPropertyField } from '@vinyasa/lists';
import type { ColumnField, FilterField, ListContext, PropertyField, ShownField } from '@vinyasa/lists';
import {
  AlignLeft,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CircleDashed,
  CircleDot,
  Folder,
  Gauge,
  GitPullRequest,
  Hash,
  History,
  ListTree,
  Network,
  SignalHigh,
  Tag,
  Type,
  UserPen,
  UserRound,
  UsersRound,
} from 'lucide-react';
import type { ReactNode } from 'react';

const SIZE = 14;

interface FieldDescription {
  label: string;
  icon: ReactNode;
}

type AnyField = ColumnField | FilterField | ShownField;

const FIXED_FIELDS: Record<Exclude<AnyField, PropertyField>, FieldDescription> = {
  status: { label: 'Status', icon: <CircleDashed size={SIZE} /> },
  assignee: { label: 'Assignee', icon: <UserRound size={SIZE} /> },
  priority: { label: 'Priority', icon: <SignalHigh size={SIZE} /> },
  due: { label: 'Due date', icon: <CalendarDays size={SIZE} /> },
  start: { label: 'Start date', icon: <CalendarClock size={SIZE} /> },
  label: { label: 'Label', icon: <Tag size={SIZE} /> },
  project: { label: 'Project', icon: <Folder size={SIZE} /> },
  estimate: { label: 'Estimate', icon: <Gauge size={SIZE} /> },
  pullRequest: { label: 'Pull request', icon: <GitPullRequest size={SIZE} /> },
  creator: { label: 'Creator', icon: <UserPen size={SIZE} /> },
  created: { label: 'Created', icon: <CalendarDays size={SIZE} /> },
  updated: { label: 'Last updated', icon: <History size={SIZE} /> },
  completed: { label: 'Completed', icon: <CalendarCheck size={SIZE} /> },
  title: { label: 'Title', icon: <Type size={SIZE} /> },
  key: { label: 'ID', icon: <Hash size={SIZE} /> },
  parent: { label: 'Parent issue', icon: <Network size={SIZE} /> },
  subIssues: { label: 'Sub-issue count', icon: <ListTree size={SIZE} /> },
};

const PROPERTY_ICONS: Record<PropertyType, ReactNode> = {
  select: <CircleDot size={SIZE} />,
  multiSelect: <Tag size={SIZE} />,
  number: <Hash size={SIZE} />,
  text: <Type size={SIZE} />,
  date: <CalendarDays size={SIZE} />,
  people: <UsersRound size={SIZE} />,
  readOnly: <AlignLeft size={SIZE} />,
};

export function describeField(field: AnyField, { properties, statusLabel }: ListContext): FieldDescription {
  if (field === 'status') {
    return { ...FIXED_FIELDS.status, label: statusLabel };
  }
  if (!isPropertyField(field)) {
    return FIXED_FIELDS[field];
  }
  const property = properties.get(field);
  return property
    ? { label: property.name, icon: PROPERTY_ICONS[property.type] }
    : { label: 'Unknown field', icon: <AlignLeft size={SIZE} /> };
}
