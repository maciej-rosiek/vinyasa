import type { Property, PropertyValue, Task } from '@vinyasa/core';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Dot, NONE, dayOptions, typedDayOptions, useUserOptions } from '../pickers/options.tsx';
import { useQuery, useStore } from '../replica/index.ts';
import type { Store } from '../replica/index.ts';
import { dayLabel } from '../ui/dates.ts';
import { Menu } from '../ui/menu.tsx';
import type { MenuOption } from '../ui/menu.tsx';
import { useActions } from './actions.ts';
import { fieldsOf } from './inherited-fields.ts';
import { idsWithSelection } from './targets.ts';

export interface PropertyEditorProps {
  task: Task;
  property: Property;
  value: PropertyValue;
  emptyLabel?: string;
  onChanged?(): void;
}

export function PropertyEditor({ task, property, value, emptyLabel = 'Empty', onChanged }: PropertyEditorProps) {
  const actions = useActions();
  const store = useStore();
  const [anchor, setAnchor] = useState<Element | null>(null);
  const targets = () => idsWithProperty(store, idsWithSelection(task.id), property.id);
  const change = (next: PropertyValue) => {
    onChanged?.();
    actions.update(targets(), { properties: { [property.id]: next } });
  };
  if (property.type === 'number' || property.type === 'text') {
    return <TypedValue key={String(value)} property={property} value={value} emptyLabel={emptyLabel} onChange={change} />;
  }
  return (
    <>
      <button
        type="button"
        disabled={property.type === 'readOnly'}
        onClick={(event) => setAnchor(event.currentTarget)}
        className="-mx-1.5 flex min-h-7 min-w-0 flex-1 items-center gap-1.5 rounded-md px-1.5 text-left enabled:hover:bg-active"
      >
        <span className="sr-only">{property.name}: </span>
        <PropertyDisplay property={property} value={value} emptyLabel={emptyLabel} />
      </button>
      {anchor && (
        <PropertyMenu
          anchor={anchor}
          property={property}
          value={value}
          onChange={change}
          onToggle={(optionId, on) => {
            onChanged?.();
            actions.setPropertyOption(targets(), property.id, optionId, on);
          }}
          onClose={() => setAnchor(null)}
        />
      )}
    </>
  );
}

function idsWithProperty(store: Store, taskIds: string[], propertyId: string): string[] {
  return taskIds.filter((id) => {
    const task = store.get('task', id);
    return task && fieldsOf(store, task).some((property) => property.id === propertyId);
  });
}

function TypedValue({
  property,
  value,
  emptyLabel,
  onChange,
}: {
  property: Property;
  value: PropertyValue;
  emptyLabel: string;
  onChange(value: PropertyValue): void;
}) {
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
      placeholder={emptyLabel}
      inputMode={property.type === 'number' ? 'decimal' : 'text'}
      onBlur={(event) => save(event.target.value)}
      onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
      className="-mx-1.5 h-7 min-w-0 flex-1 rounded-md bg-transparent px-1.5 placeholder:text-ink-faint hover:bg-active focus:bg-active"
    />
  );
}

function PropertyDisplay({ property, value, emptyLabel }: { property: Property; value: PropertyValue; emptyLabel: string }): ReactNode {
  const chosenIds = Array.isArray(value) ? value : value === null ? [] : [String(value)];
  const names = useQuery(
    ['user'],
    (store) => (property.type === 'people' ? chosenIds.flatMap((id) => store.get('user', id)?.name ?? []) : []),
    [property, value],
  );
  if (chosenIds.length === 0) {
    return <span className="text-ink-faint">{emptyLabel}</span>;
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
  onToggle(optionId: string, on: boolean): void;
  onClose(): void;
}) {
  const { anchor, property, value, onChange, onToggle, onClose } = props;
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
          onToggle(id, !chosen.includes(id));
        } else {
          onChange(id === NONE ? null : id);
        }
      }}
      onClose={onClose}
    />
  );
}
