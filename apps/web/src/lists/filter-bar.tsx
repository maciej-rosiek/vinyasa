import { CalendarDays, CircleDashed, Folder, ListFilter, SignalHigh, Tag, UserPen, UserRound, X } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { useQuery } from '../replica/index.ts';
import { NONE, priorityOptions, statusOptions, useLabelOptions, useProjectOptions, useUserOptions } from '../pickers/options.tsx';
import { KIND_ORDER } from '../tasks/statuses.ts';
import { Button, IconButton } from '../ui/button.tsx';
import { STATUS_KIND_LABEL, StatusIcon } from '../ui/icons.tsx';
import { Menu } from '../ui/menu.tsx';
import type { MenuOption } from '../ui/menu.tsx';
import { FILTER_FIELDS } from './display.ts';
import type { Display, Filter, FilterField } from './display.ts';

const SIZE = 14;

const FIELDS: Record<FilterField, { label: string; icon: ReactNode }> = {
  status: { label: 'Status', icon: <CircleDashed size={SIZE} /> },
  assignee: { label: 'Assignee', icon: <UserRound size={SIZE} /> },
  priority: { label: 'Priority', icon: <SignalHigh size={SIZE} /> },
  label: { label: 'Label', icon: <Tag size={SIZE} /> },
  project: { label: 'Project', icon: <Folder size={SIZE} /> },
  creator: { label: 'Creator', icon: <UserPen size={SIZE} /> },
  due: { label: 'Due date', icon: <CalendarDays size={SIZE} /> },
};

const DUE_OPTIONS: MenuOption[] = [
  { id: 'overdue', label: 'Overdue' },
  { id: 'today', label: 'Today' },
  { id: 'week', label: 'In the next 7 days' },
  { id: 'any', label: 'Has a due date' },
  { id: NONE, label: 'No due date' },
];

interface FilterProps {
  filters: Filter[];
  projectId: string | null;
  onChange(change: Partial<Display>): void;
}

export function FilterButton({
  filters,
  projectId,
  onChange,
  isOpen,
  onOpenChange,
}: FilterProps & { isOpen: boolean; onOpenChange(isOpen: boolean): void }) {
  const [button, setButton] = useState<HTMLButtonElement | null>(null);
  const [field, setField] = useState<FilterField | null>(null);
  const available = FILTER_FIELDS.filter((candidate) => candidate !== 'project' || projectId === null);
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
          options={available.map((id) => ({ id, ...FIELDS[id] }))}
          onChoose={(id) => setField(FILTER_FIELDS.find((candidate) => candidate === id) ?? null)}
          keepOpen
          onClose={close}
        />
      )}
      {isOpen && field !== null && (
        <ValueMenu
          key={field}
          anchor={button}
          filter={filterOn(filters, field)}
          projectId={projectId}
          onClose={close}
          onChange={(filter) => onChange({ filters: withFilter(filters, filter) })}
        />
      )}
    </>
  );
}

export function FilterChips({ filters, projectId, onChange }: FilterProps) {
  if (filters.length === 0) {
    return null;
  }
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line px-4 py-2">
      {filters.map((filter) => (
        <FilterChip
          key={filter.field}
          filter={filter}
          projectId={projectId}
          onChange={(next) => onChange({ filters: withFilter(filters, next) })}
        />
      ))}
      <Button variant="ghost" className="h-6" onClick={() => onChange({ filters: [] })}>
        Clear
      </Button>
    </div>
  );
}

function FilterChip({ filter, projectId, onChange }: { filter: Filter; projectId: string | null; onChange(filter: Filter): void }) {
  const [anchor, setAnchor] = useState<Element | null>(null);
  const options = useValueOptions(filter, projectId);
  const chosen = options.filter(({ id }) => filter.values.includes(id));
  const part = 'flex h-6 items-center gap-1.5 px-2 hover:bg-active';
  return (
    <div className="flex items-center divide-x divide-line-strong overflow-hidden rounded-md border border-line-strong text-mini text-ink-muted">
      <span className="flex h-6 items-center gap-1.5 px-2">
        {FIELDS[filter.field].icon}
        {FIELDS[filter.field].label}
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
      {anchor && <ValueMenu anchor={anchor} filter={filter} projectId={projectId} onClose={() => setAnchor(null)} onChange={onChange} />}
    </div>
  );
}

function ValueMenu(props: {
  anchor: Element | null;
  filter: Filter;
  projectId: string | null;
  onChange(filter: Filter): void;
  onClose(): void;
}) {
  const { anchor, filter, projectId, onChange, onClose } = props;
  const options = useValueOptions(filter, projectId);
  const toggle = (id: string) =>
    onChange({ ...filter, values: filter.values.includes(id) ? filter.values.filter((value) => value !== id) : [...filter.values, id] });
  return (
    <Menu
      isMultiple
      anchor={anchor}
      placement="bottom-end"
      placeholder={`${FIELDS[filter.field].label}...`}
      options={options.map((option) => ({ ...option, hint: undefined, checked: filter.values.includes(option.id) }))}
      onChoose={toggle}
      onClose={onClose}
    />
  );
}

function useValueOptions({ field, values }: Filter, projectId: string | null): MenuOption[] {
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
      return users;
    case 'creator':
      return users.filter(({ id }) => id !== NONE);
    case 'priority':
      return priorityOptions(null);
    case 'label':
      return [...labels, { id: NONE, label: 'No label' }];
    case 'project':
      return projects;
    case 'due':
      return DUE_OPTIONS;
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
