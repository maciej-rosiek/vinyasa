import type { Property, PropertyValue, Task } from '@vinyasa/core';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Dot, NONE, dayOptions, typedDayOptions, useUserOptions } from '../pickers/options.tsx';
import { useQuery } from '../replica/index.ts';
import { dayLabel } from '../ui/dates.ts';
import { useSharedValue } from '../ui/keyed-state.ts';
import { Menu } from '../ui/menu.tsx';
import type { MenuOption } from '../ui/menu.tsx';
import { storedFlag } from '../ui/storage.ts';
import { useActions } from './actions.ts';
import { Group } from './task-properties.tsx';

const showsEmptyFields = storedFlag('empty-fields', false);

function isFilled(value: PropertyValue | undefined): boolean {
  return value !== undefined && value !== null && value !== '' && !(Array.isArray(value) && value.length === 0);
}

export function CustomProperties({ task }: { task: Task }) {
  const properties = useQuery(
    ['project'],
    (store) => {
      const all = task.placements.flatMap(({ projectId }) => store.get('project', projectId)?.properties ?? []);
      return all.filter(({ id }, index) => all.findIndex((property) => property.id === id) === index);
    },
    [task.placements],
  );
  const showsEmpty = useSharedValue(showsEmptyFields);
  const [changedIds, setChangedIds] = useState<ReadonlySet<string>>(new Set());
  const available = properties.filter(({ id, type }) => type !== 'readOnly' || isFilled(task.properties[id]));
  const isKept = ({ id }: Property) => isFilled(task.properties[id]) || changedIds.has(id);
  const emptyCount = available.filter((property) => !isKept(property)).length;
  const shown = showsEmpty ? available : available.filter(isKept);
  return available.length === 0 ? null : (
    <Group title="Fields">
      <div className="grid grid-cols-[fit-content(55%)_minmax(0,1fr)] gap-x-4 px-2">
        {shown.map((property) => (
          <PropertyRow
            key={property.id}
            task={task}
            property={property}
            value={task.properties[property.id] ?? null}
            onChanged={() => setChangedIds((current) => new Set([...current, property.id]))}
          />
        ))}
      </div>
      {emptyCount > 0 && (
        <button
          type="button"
          aria-expanded={showsEmpty}
          onClick={() => showsEmptyFields.set(!showsEmpty)}
          className="ml-2 inline-flex h-6 items-center gap-1 self-start rounded-full px-1.5 text-mini text-ink-faint hover:bg-active hover:text-ink"
        >
          {showsEmpty ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          {showsEmpty ? 'Hide empty fields' : `Show ${emptyCount} empty ${emptyCount === 1 ? 'field' : 'fields'}`}
        </button>
      )}
    </Group>
  );
}

interface PropertyRowProps {
  task: Task;
  property: Property;
  value: PropertyValue;
  onChanged(): void;
}

function PropertyRow({ task, property, value, onChanged }: PropertyRowProps) {
  const actions = useActions();
  const [anchor, setAnchor] = useState<Element | null>(null);
  const change = (next: PropertyValue) => {
    onChanged();
    actions.update([task.id], { properties: { [property.id]: next } });
  };
  const isTyped = property.type === 'number' || property.type === 'text';
  return (
    <div className="col-span-2 grid min-h-8 grid-cols-subgrid items-center">
      <span className="py-1 text-ink-faint wrap-anywhere">{property.name}</span>
      <div className="flex min-w-0">
        {isTyped ? (
          <TypedValue key={String(value)} property={property} value={value} onChange={change} />
        ) : (
          <button
            type="button"
            aria-label={property.name}
            disabled={property.type === 'readOnly'}
            onClick={(event) => setAnchor(event.currentTarget)}
            className="-mx-1.5 flex min-h-7 min-w-0 flex-1 items-center gap-1.5 rounded-md px-1.5 text-left enabled:hover:bg-active"
          >
            <PropertyDisplay property={property} value={value} />
          </button>
        )}
      </div>
      {anchor && <PropertyMenu anchor={anchor} property={property} value={value} onChange={change} onClose={() => setAnchor(null)} />}
    </div>
  );
}

function TypedValue({ property, value, onChange }: { property: Property; value: PropertyValue; onChange(value: PropertyValue): void }) {
  const initial = value === null ? '' : String(value);
  const save = (text: string) => {
    const typed = text.trim();
    if (typed === initial) {
      return;
    }
    if (property.type === 'text') {
      onChange(typed);
    } else if (typed === '' || Number.isFinite(Number(typed))) {
      onChange(typed === '' ? null : Number(typed));
    }
  };
  return (
    <input
      aria-label={property.name}
      defaultValue={initial}
      placeholder="Empty"
      inputMode={property.type === 'number' ? 'decimal' : 'text'}
      onBlur={(event) => save(event.target.value)}
      onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
      className="-mx-1.5 h-7 min-w-0 flex-1 rounded-md bg-transparent px-1.5 placeholder:text-ink-faint hover:bg-active focus:bg-active"
    />
  );
}

function PropertyDisplay({ property, value }: { property: Property; value: PropertyValue }): ReactNode {
  const chosenIds = Array.isArray(value) ? value : value === null ? [] : [String(value)];
  const names = useQuery(
    ['user'],
    (store) => (property.type === 'people' ? chosenIds.flatMap((id) => store.get('user', id)?.name ?? []) : []),
    [property, value],
  );
  if (chosenIds.length === 0) {
    return <span className="text-ink-faint">Empty</span>;
  }
  switch (property.type) {
    case 'select':
    case 'multiSelect':
      return (
        <span className="flex min-w-0 flex-wrap gap-x-2">
          {property.options
            .filter(({ id }) => chosenIds.includes(id))
            .map(({ id, name, color }) => (
              <span key={id} title={name} className="flex min-w-0 items-center gap-1.5">
                <Dot color={color} />
                <span className="truncate">{name}</span>
              </span>
            ))}
        </span>
      );
    case 'people':
      return <span className="truncate">{names.join(', ')}</span>;
    case 'date':
      return dayLabel(String(value));
    default:
      return <span className="truncate">{String(value)}</span>;
  }
}

function PropertyMenu(props: {
  anchor: Element;
  property: Property;
  value: PropertyValue;
  onChange(value: PropertyValue): void;
  onClose(): void;
}) {
  const { anchor, property, value, onChange, onClose } = props;
  const users = useUserOptions(undefined, { withNone: false });
  const chosen = Array.isArray(value) ? value : [];
  const isMultiple = property.type === 'multiSelect' || property.type === 'people';
  const options: MenuOption[] =
    property.type === 'date'
      ? dayOptions(typeof value === 'string' ? value : null)
      : property.type === 'people'
        ? users.map((user) => ({ ...user, checked: chosen.includes(user.id) }))
        : [
            ...(isMultiple ? [] : [{ id: NONE, label: 'Empty', checked: value === null }]),
            ...property.options.map(({ id, name, color }) => ({
              id,
              label: name,
              icon: <Dot color={color} />,
              checked: id === value || chosen.includes(id),
            })),
          ];
  return (
    <Menu
      anchor={anchor}
      isMultiple={isMultiple}
      options={options}
      optionsFor={property.type === 'date' ? typedDayOptions : undefined}
      placeholder={`${property.name}...`}
      onChoose={(id) => {
        if (isMultiple) {
          onChange(chosen.includes(id) ? chosen.filter((candidate) => candidate !== id) : [...chosen, id]);
        } else {
          onChange(id === NONE ? null : id);
        }
      }}
      onClose={onClose}
    />
  );
}
