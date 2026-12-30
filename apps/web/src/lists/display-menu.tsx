import { Columns3, List, SlidersHorizontal, Table2 } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Button, IconButton } from '../ui/button.tsx';
import { Popover } from '../ui/popover.tsx';
import type { Display } from './display.ts';
import { isGroupable } from './properties.ts';
import type { ListContext } from './properties.ts';

type Choices<Value> = [value: Value, label: string];

const GROUPINGS: [Display['groupBy'], string][] = [
  ['status', 'Status'],
  ['assignee', 'Assignee'],
  ['priority', 'Priority'],
  ['project', 'Project'],
  ['label', 'Label'],
  ['none', 'No grouping'],
];
const ORDERINGS: [Display['orderBy'], string][] = [
  ['manual', 'Manual'],
  ['priority', 'Priority'],
  ['updated', 'Last updated'],
  ['created', 'Created'],
  ['due', 'Due date'],
  ['title', 'Title'],
  ['status', 'Status'],
  ['assignee', 'Assignee'],
  ['start', 'Start date'],
  ['estimate', 'Estimate'],
];
const CLOSED: [Display['closed'], string][] = [
  ['all', 'All'],
  ['week', 'Past week'],
  ['none', 'None'],
];

export interface DisplayMenuProps {
  display: Display;
  context: ListContext;
  isChanged: boolean;
  onChange(change: Partial<Display>): void;
  onReset(): void;
}

export function DisplayMenu({ display, context, isChanged, onChange, onReset }: DisplayMenuProps) {
  const [button, setButton] = useState<HTMLButtonElement | null>(null);
  const [isOpen, setOpen] = useState(false);
  const isProject = context.projectId !== null;
  const properties = [...context.properties];
  return (
    <>
      <IconButton
        ref={setButton}
        label="Display options"
        data-popover={isOpen ? '' : undefined}
        aria-pressed={isOpen}
        onClick={() => setOpen(!isOpen)}
      >
        <SlidersHorizontal size={15} />
      </IconButton>
      {isOpen && (
        <Popover anchor={button} placement="bottom-end" onClose={() => setOpen(false)} className="w-72 p-3">
          <div className="grid grid-cols-3 gap-1 rounded-lg bg-active p-0.5">
            <LayoutButton isActive={display.layout === 'list'} onClick={() => onChange({ layout: 'list' })}>
              <List size={15} /> List
            </LayoutButton>
            <LayoutButton isActive={display.layout === 'table'} onClick={() => onChange({ layout: 'table' })}>
              <Table2 size={15} /> Table
            </LayoutButton>
            <LayoutButton isActive={display.layout === 'board'} onClick={() => onChange({ layout: 'board' })}>
              <Columns3 size={15} /> Board
            </LayoutButton>
          </div>
          <div className="mt-3 flex flex-col gap-2">
            <Choice
              label="Grouping"
              value={display.groupBy}
              choices={[
                ...GROUPINGS.filter(([value]) => !isProject || value !== 'project'),
                ...properties
                  .filter(([, property]) => isGroupable(property))
                  .map(([field, { name }]): Choices<Display['groupBy']> => [field, name]),
              ]}
              onChange={(groupBy) => onChange({ groupBy })}
            />
            <Choice
              label="Ordering"
              value={display.orderBy}
              choices={[
                ...ORDERINGS.filter(([value]) => isProject || value !== 'manual'),
                ...properties.map(([field, { name }]): Choices<Display['orderBy']> => [field, name]),
              ]}
              onChange={(orderBy) => onChange({ orderBy, isReversed: false })}
            />
            {display.orderBy !== 'manual' && (
              <Toggle label="Reverse the order" isOn={display.isReversed} onChange={(isReversed) => onChange({ isReversed })} />
            )}
            <Choice label="Completed issues" value={display.closed} choices={CLOSED} onChange={(closed) => onChange({ closed })} />
            <Toggle label="Show sub-issues" isOn={display.subIssues} onChange={(subIssues) => onChange({ subIssues })} />
            <Toggle label="Show empty groups" isOn={display.emptyGroups} onChange={(emptyGroups) => onChange({ emptyGroups })} />
          </div>
          {isChanged && (
            <div className="mt-3 flex justify-end border-t border-line pt-3">
              <Button variant="ghost" onClick={onReset}>
                Reset
              </Button>
            </div>
          )}
        </Popover>
      )}
    </>
  );
}

function LayoutButton({ isActive, onClick, children }: { isActive: boolean; onClick(): void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={isActive}
      onClick={onClick}
      className={`flex h-7 items-center justify-center gap-1.5 rounded-md font-medium ${isActive ? 'bg-panel shadow-sm dark:bg-line-strong' : 'text-ink-muted'}`}
    >
      {children}
    </button>
  );
}

function Choice<Value extends string>(props: { label: string; value: Value; choices: [Value, string][]; onChange(value: Value): void }) {
  const { label, value, choices, onChange } = props;
  return (
    <label className="flex h-7 items-center justify-between gap-3">
      <span className="text-ink-muted">{label}</span>
      <select
        value={value}
        onChange={(event) => {
          const chosen = choices.find(([candidate]) => candidate === event.target.value);
          if (chosen) {
            onChange(chosen[0]);
          }
        }}
        className="h-7 w-32 rounded-md border border-line-strong bg-raised px-2"
      >
        {choices.map(([candidate, name]) => (
          <option key={candidate} value={candidate}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Toggle({ label, isOn, onChange }: { label: string; isOn: boolean; onChange(isOn: boolean): void }) {
  return (
    <label className="flex h-7 items-center justify-between gap-3">
      <span className="text-ink-muted">{label}</span>
      <input type="checkbox" role="switch" checked={isOn} onChange={(event) => onChange(event.target.checked)} className="peer sr-only" />
      <span className="relative h-4 w-7 rounded-full bg-line-strong transition-colors peer-checked:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-accent after:absolute after:top-0.5 after:left-0.5 after:size-3 after:rounded-full after:bg-white after:transition-transform peer-checked:after:translate-x-3" />
    </label>
  );
}
