import type { Property, PropertyValue, Task } from '@vinyasa/core';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Dot, NONE, dayOptions, typedDayOptions, useUserOptions } from '../pickers/options.tsx';
import { useQuery } from '../replica/index.ts';
import { dayLabel } from '../ui/dates.ts';
import { Menu } from '../ui/menu.tsx';
import type { MenuOption } from '../ui/menu.tsx';
import { useActions } from './actions.ts';
import { Group } from './task-properties.tsx';

export function CustomProperties({ task }: { task: Task }) {
  const properties = useQuery(
    ['project'],
    (store) => {
      const all = task.placements.flatMap(({ projectId }) => store.get('project', projectId)?.properties ?? []);
      return all.filter(({ id }, index) => all.findIndex((property) => property.id === id) === index);
    },
    [task.placements],
  );
  const shown = properties.filter(({ id, type }) => type !== 'readOnly' || (task.properties[id] ?? null) !== null);
  return shown.length === 0 ? null : (
    <Group title="Fields">
      {shown.map((property) => (
        <PropertyRow key={property.id} task={task} property={property} value={task.properties[property.id] ?? null} />
      ))}
    </Group>
  );
}

function PropertyRow({ task, property, value }: { task: Task; property: Property; value: PropertyValue }) {
  const actions = useActions();
  const [anchor, setAnchor] = useState<Element | null>(null);
  const change = (next: PropertyValue) => actions.update([task.id], { properties: { [property.id]: next } });
  const isTyped = property.type === 'number' || property.type === 'text';
  return (
    <div className="flex min-h-8 items-center gap-2 px-2">
      <span className="w-22 shrink-0 truncate text-ink-faint" title={property.name}>
        {property.name}
      </span>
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
        <span className="flex flex-wrap gap-x-2">
          {property.options
            .filter(({ id }) => chosenIds.includes(id))
            .map(({ id, name, color }) => (
              <span key={id} className="flex items-center gap-1.5">
                <Dot color={color} />
                {name}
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
