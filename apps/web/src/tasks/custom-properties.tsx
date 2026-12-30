import type { Property, PropertyValue, Task } from '@vinyasa/core';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { useState } from 'react';
import { useQuery } from '../replica/index.ts';
import { useSharedValue } from '../ui/keyed-state.ts';
import { storedFlag } from '../ui/storage.ts';
import { PropertyEditor } from './property-editor.tsx';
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

function PropertyRow({ property, ...editor }: PropertyRowProps) {
  return (
    <div className="col-span-2 grid min-h-8 grid-cols-subgrid items-center">
      <span className="py-1 text-ink-faint wrap-anywhere">{property.name}</span>
      <div className="flex min-w-0">
        <PropertyEditor property={property} {...editor} />
      </div>
    </div>
  );
}
