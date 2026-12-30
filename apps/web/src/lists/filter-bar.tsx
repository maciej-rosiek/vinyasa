import type { Property } from '@vinyasa/core';
import { ListFilter, UserRound, X } from 'lucide-react';
import { useState } from 'react';
import { useQuery } from '../replica/index.ts';
import { Dot, NONE, priorityOptions, statusOptions, useLabelOptions, useProjectOptions, useUserOptions } from '../pickers/options.tsx';
import { KIND_ORDER } from '../tasks/statuses.ts';
import { Button, IconButton } from '../ui/button.tsx';
import { STATUS_KIND_LABEL, StatusIcon } from '../ui/icons.tsx';
import { Menu } from '../ui/menu.tsx';
import type { MenuOption } from '../ui/menu.tsx';
import { FILTER_FIELDS } from './display.ts';
import type { Display, Filter, FilterField } from './display.ts';
import { describeField } from './fields.tsx';
import { ANY, ME } from './filtering.ts';
import type { ListContext } from './properties.ts';

const ME_OPTION: MenuOption = { id: ME, label: 'Me', hint: 'whoever looks', icon: <UserRound size={14} /> };

const DAY_OPTIONS: MenuOption[] = [
  { id: 'overdue', label: 'Overdue' },
  { id: 'today', label: 'Today' },
  { id: 'week', label: 'In the next 7 days' },
  { id: ANY, label: 'Has a date' },
  { id: NONE, label: 'No date' },
];

interface FilterProps {
  filters: Filter[];
  context: ListContext;
  onChange(change: Partial<Display>): void;
}

export function FilterButton({
  filters,
  context,
  onChange,
  isOpen,
  onOpenChange,
}: FilterProps & { isOpen: boolean; onOpenChange(isOpen: boolean): void }) {
  const [button, setButton] = useState<HTMLButtonElement | null>(null);
  const [field, setField] = useState<FilterField | null>(null);
  const available: FilterField[] = [
    ...FILTER_FIELDS.filter((candidate) => candidate !== 'project' || context.projectId === null),
    ...context.properties.keys(),
  ];
  const close = () => {
    setField(null);
    onOpenChange(false);
  };
  return (
    <>
      <IconButton
        ref={setButton}
        label="Filter"
        aria-pressed={filters.length > 0}
        onClick={() => onOpenChange(!isOpen)}
        data-popover={isOpen ? '' : undefined}
      >
        <ListFilter size={15} />
      </IconButton>
      {isOpen && field === null && (
        <Menu
          key="fields"
          anchor={button}
          placement="bottom-end"
          placeholder="Filter by..."
          shortcut="F"
          options={available.map((id) => ({ id, ...describeField(id, context.properties) }))}
          onChoose={(id) => setField(available.find((candidate) => candidate === id) ?? null)}
          keepOpen
          onClose={close}
        />
      )}
      {isOpen && field !== null && (
        <ValueMenu
          key={field}
          anchor={button}
          filter={filterOn(filters, field)}
          context={context}
          onClose={close}
          onChange={(filter) => onChange({ filters: withFilter(filters, filter) })}
        />
      )}
    </>
  );
}

export function FilterChips({ filters, context, onChange }: FilterProps) {
  if (filters.length === 0) {
    return null;
  }
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line px-4 py-2">
      {filters.map((filter) => (
        <FilterChip
          key={filter.field}
          filter={filter}
          context={context}
          onChange={(next) => onChange({ filters: withFilter(filters, next) })}
        />
      ))}
      <Button variant="ghost" className="h-6" onClick={() => onChange({ filters: [] })}>
        Clear
      </Button>
    </div>
  );
}

function FilterChip({ filter, context, onChange }: { filter: Filter; context: ListContext; onChange(filter: Filter): void }) {
  const [anchor, setAnchor] = useState<Element | null>(null);
  const options = useValueOptions(filter, context);
  const { label, icon } = describeField(filter.field, context.properties);
  const chosen = options.filter(({ id }) => filter.values.includes(id));
  const part = 'flex h-6 items-center gap-1.5 px-2 hover:bg-active';
  return (
    <div className="flex items-center divide-x divide-line-strong overflow-hidden rounded-md border border-line-strong text-mini text-ink-muted">
      <span className="flex h-6 items-center gap-1.5 px-2">
        {icon}
        {label}
      </span>
      <button type="button" className={part} onClick={() => onChange({ ...filter, isNegated: !filter.isNegated })}>
        {filter.isNegated ? 'is not' : 'is'}
      </button>
      <button type="button" className={`${part} text-ink`} onClick={(event) => setAnchor(event.currentTarget)}>
        {chosen.length === 1 ? chosen[0]?.icon : null}
        {chosen.length === 1 ? chosen[0]?.label : `${chosen.length} values`}
      </button>
      <button type="button" aria-label="Remove filter" className={part} onClick={() => onChange({ ...filter, values: [] })}>
        <X size={12} />
      </button>
      {anchor && <ValueMenu anchor={anchor} filter={filter} context={context} onClose={() => setAnchor(null)} onChange={onChange} />}
    </div>
  );
}

function ValueMenu(props: {
  anchor: Element | null;
  filter: Filter;
  context: ListContext;
  onChange(filter: Filter): void;
  onClose(): void;
}) {
  const { anchor, filter, context, onChange, onClose } = props;
  const options = useValueOptions(filter, context);
  const toggle = (id: string) =>
    onChange({ ...filter, values: filter.values.includes(id) ? filter.values.filter((value) => value !== id) : [...filter.values, id] });
  return (
    <Menu
      isMultiple
      anchor={anchor}
      placement="bottom-end"
      placeholder={`${describeField(filter.field, context.properties).label}...`}
      options={options.map((option) => ({
        ...option,
        hint: option.id === ME ? option.hint : undefined,
        checked: filter.values.includes(option.id),
      }))}
      onChoose={toggle}
      onClose={onClose}
    />
  );
}

function useValueOptions({ field, values }: Filter, { projectId, properties }: ListContext): MenuOption[] {
  const statuses = useQuery(['project'], (store) => (projectId === null ? null : (store.get('project', projectId)?.statuses ?? [])), [
    projectId,
  ]);
  const users = useUserOptions(undefined);
  const labels = useLabelOptions(values);
  const projects = useProjectOptions(values, { withNone: true });
  switch (field) {
    case 'status':
      return statuses === null
        ? KIND_ORDER.map((kind) => ({ id: kind, label: STATUS_KIND_LABEL[kind], icon: <StatusIcon kind={kind} /> }))
        : statusOptions(statuses, null);
    case 'assignee':
      return [ME_OPTION, ...users];
    case 'creator':
      return [ME_OPTION, ...users.filter(({ id }) => id !== NONE)];
    case 'priority':
      return priorityOptions(null);
    case 'label':
      return [...labels, { id: NONE, label: 'No label' }];
    case 'project':
      return projects;
    case 'due':
      return DAY_OPTIONS;
    default:
      return propertyValueOptions(properties.get(field), users);
  }
}

function propertyValueOptions(property: Property | undefined, users: MenuOption[]): MenuOption[] {
  const presence = [
    { id: ANY, label: 'Has a value' },
    { id: NONE, label: 'Empty' },
  ];
  switch (property?.type) {
    case 'select':
    case 'multiSelect':
      return [...property.options.map(({ id, name, color }) => ({ id, label: name, icon: <Dot color={color} /> })), ...presence];
    case 'people':
      return [ME_OPTION, ...users.filter(({ id }) => id !== NONE), ...presence];
    case 'date':
      return DAY_OPTIONS;
    default:
      return presence;
  }
}

function filterOn(filters: Filter[], field: FilterField): Filter {
  return filters.find((filter) => filter.field === field) ?? { field, values: [], isNegated: false };
}

function withFilter(filters: Filter[], filter: Filter): Filter[] {
  if (filter.values.length === 0) {
    return filters.filter(({ field }) => field !== filter.field);
  }
  return filters.some(({ field }) => field === filter.field)
    ? filters.map((candidate) => (candidate.field === filter.field ? filter : candidate))
    : [...filters, filter];
}
