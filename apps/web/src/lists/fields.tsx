import type { Property, PropertyType } from '@vinyasa/core';
import {
  AlignLeft,
  CalendarClock,
  CalendarDays,
  CircleDashed,
  CircleDot,
  Folder,
  Gauge,
  Hash,
  History,
  SignalHigh,
  Tag,
  Type,
  UserPen,
  UserRound,
  UsersRound,
} from 'lucide-react';
import type { ReactNode } from 'react';
import type { ColumnField, FilterField } from './display.ts';
import { isPropertyField } from './properties.ts';
import type { PropertyField } from './properties.ts';

const SIZE = 14;

interface FieldDescription {
  label: string;
  icon: ReactNode;
}

const FIXED_FIELDS: Record<Exclude<ColumnField | FilterField, PropertyField>, FieldDescription> = {
  status: { label: 'Status', icon: <CircleDashed size={SIZE} /> },
  assignee: { label: 'Assignee', icon: <UserRound size={SIZE} /> },
  priority: { label: 'Priority', icon: <SignalHigh size={SIZE} /> },
  due: { label: 'Due date', icon: <CalendarDays size={SIZE} /> },
  start: { label: 'Start date', icon: <CalendarClock size={SIZE} /> },
  label: { label: 'Label', icon: <Tag size={SIZE} /> },
  project: { label: 'Project', icon: <Folder size={SIZE} /> },
  estimate: { label: 'Estimate', icon: <Gauge size={SIZE} /> },
  creator: { label: 'Creator', icon: <UserPen size={SIZE} /> },
  created: { label: 'Created', icon: <CalendarDays size={SIZE} /> },
  updated: { label: 'Last updated', icon: <History size={SIZE} /> },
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

export function describeField(field: ColumnField | FilterField, properties: ReadonlyMap<PropertyField, Property>): FieldDescription {
  if (!isPropertyField(field)) {
    return FIXED_FIELDS[field];
  }
  const property = properties.get(field);
  return property
    ? { label: property.name, icon: PROPERTY_ICONS[property.type] }
    : { label: 'Unknown field', icon: <AlignLeft size={SIZE} /> };
}
