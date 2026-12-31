import { GROUPINGS, ORDERINGS, isGroupable, showsEveryColumn } from '@vinyasa/lists';
import type { Display, Grouping, ListContext, Ordering } from '@vinyasa/lists';
import { ArrowDownNarrowWide, ArrowUpNarrowWide, Columns3, List, SlidersHorizontal, Table2 } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Button, IconButton } from '../ui/button.tsx';
import { Popover } from '../ui/popover.tsx';
import { usePageKey } from '../ui/scroll-memory.ts';
import { Select } from '../ui/select.tsx';
import type { Choice } from '../ui/select.tsx';
import { directionLabel, sortedBy } from './columns.ts';
import { changeFolding } from './folding.ts';
import { describeField } from './fields.tsx';
import { availableShownFields, defaultFields } from './shown-fields.ts';
import { toggledTrees } from './trees.ts';

const CLOSED: Choice<Display['closed']>[] = [
  { value: 'all', label: 'All' },
  { value: 'week', label: 'Past week' },
  { value: 'none', label: 'None' },
];
const SUB_ISSUES: Choice<Display['subIssues']>[] = [
  { value: 'nested', label: 'Under their parent' },
  { value: 'flat', label: 'As separate issues' },
  { value: 'hidden', label: 'Hidden' },
];
const UNSORTED = 'unsorted';

export interface DisplayMenuProps {
  display: Display;
  context: ListContext;
  hasPriority: boolean;
  isOpen: boolean;
  isChanged: boolean;
  onOpenChange(isOpen: boolean): void;
  onChange(change: Partial<Display>): void;
  onReset(): void;
}

export function DisplayMenu(props: DisplayMenuProps) {
  const { isOpen, onOpenChange } = props;
  const [button, setButton] = useState<HTMLButtonElement | null>(null);
  return (
    <>
      <IconButton
        ref={setButton}
        label="Display options"
        data-popover={isOpen ? '' : undefined}
        aria-pressed={isOpen}
        onClick={() => onOpenChange(!isOpen)}
      >
        <SlidersHorizontal size={15} />
      </IconButton>
      {isOpen && (
        <Popover takesFocus anchor={button} placement="bottom-end" onClose={() => onOpenChange(false)} className="w-80">
          <DisplayOptions {...props} />
        </Popover>
      )}
    </>
  );
}

function DisplayOptions({ display, context, hasPriority, isChanged, onChange, onReset }: DisplayMenuProps) {
  const pageKey = usePageKey();
  const isProject = context.projectId !== null;
  const groupings: Choice<Grouping>[] = [
    ...GROUPINGS.filter((value) => value !== 'none' && (!isProject || value !== 'project')).map((value) => choiceOf(value, context)),
    ...[...context.properties].filter(([, property]) => isGroupable(property)).map(([field]) => choiceOf(field, context)),
  ];
  const orderings: Choice<Ordering>[] = [
    ...ORDERINGS.filter((value) => isProject || value !== 'manual').map((value) => choiceOf(value, context)),
    ...[...context.properties.keys()].map((field) => choiceOf(field, context)),
  ];
  return (
    <div className="max-h-[calc(var(--available-height)-1rem)] divide-y divide-line overflow-y-auto">
      <div className="p-3">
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
      </div>
      <div className="flex flex-col gap-1 py-2 pr-1.5 pl-3">
        <Row label="Grouping">
          <Select
            label="Grouping"
            value={display.groupBy}
            choices={[...groupings, { value: 'none', label: 'No grouping' }]}
            onChange={(groupBy) => onChange({ groupBy, subGroupBy: groupBy === display.subGroupBy ? 'none' : display.subGroupBy })}
          />
        </Row>
        {display.groupBy !== 'none' && (
          <Row label="Sub-grouping">
            <Select
              label="Sub-grouping"
              value={display.subGroupBy}
              choices={[...groupings.filter(({ value }) => value !== display.groupBy), { value: 'none', label: 'No sub-grouping' }]}
              onChange={(subGroupBy) => onChange({ subGroupBy })}
            />
          </Row>
        )}
        <Row label="Ordering">
          <Select
            label="Ordering"
            value={display.orderBy}
            choices={orderings}
            onChange={(orderBy) =>
              onChange({ orderBy, isReversed: false, ...(orderBy === 'manual' || orderBy === display.thenBy ? { thenBy: null } : {}) })
            }
          />
          {display.orderBy !== 'manual' && (
            <DirectionButton
              orderBy={display.orderBy}
              isReversed={display.isReversed}
              context={context}
              onChange={(isReversed) => onChange({ isReversed })}
            />
          )}
        </Row>
        {display.orderBy !== 'manual' && (
          <Row label="Then by">
            <Select<Ordering | typeof UNSORTED>
              label="Then by"
              value={display.thenBy ?? UNSORTED}
              choices={[
                ...orderings.filter(({ value }) => value !== 'manual' && value !== display.orderBy),
                { value: UNSORTED, label: 'Nothing else' },
              ]}
              onChange={(value) => onChange({ thenBy: value === UNSORTED ? null : value, isThenReversed: false })}
            />
            {display.thenBy !== null && (
              <DirectionButton
                orderBy={display.thenBy}
                isReversed={display.isThenReversed}
                context={context}
                onChange={(isThenReversed) => onChange({ isThenReversed })}
              />
            )}
          </Row>
        )}
      </div>
      <div className="flex flex-col gap-1 py-2 pr-1.5 pl-3">
        <Row label="Completed issues">
          <Select label="Completed issues" value={display.closed} choices={CLOSED} onChange={(closed) => onChange({ closed })} />
        </Row>
        <Row label="Sub-issues">
          <Select label="Sub-issues" value={display.subIssues} choices={SUB_ISSUES} onChange={(subIssues) => onChange({ subIssues })} />
        </Row>
        {display.subIssues === 'nested' && display.layout !== 'board' && (
          <Toggle
            label="Expand all sub-issues"
            isOn={display.expandsSubIssues}
            onChange={(expandsSubIssues) => {
              toggledTrees.set(new Set());
              changeFolding(pageKey, () => ({ trees: null, toggledTrees: [] }));
              onChange({ expandsSubIssues });
            }}
          />
        )}
        {!showsEveryColumn(display) && display.groupBy !== 'none' && (
          <Toggle label="Show empty groups" isOn={display.emptyGroups} onChange={(emptyGroups) => onChange({ emptyGroups })} />
        )}
      </div>
      {display.layout !== 'table' && <FieldToggles display={display} context={context} hasPriority={hasPriority} onChange={onChange} />}
      {isChanged && (
        <div className="flex justify-end p-2">
          <Button variant="ghost" onClick={onReset}>
            Reset
          </Button>
        </div>
      )}
    </div>
  );
}

function FieldToggles({
  display,
  context,
  hasPriority,
  onChange,
}: Pick<DisplayMenuProps, 'display' | 'context' | 'hasPriority' | 'onChange'>) {
  const shown = display.fields ?? defaultFields(display, context, hasPriority);
  return (
    <div role="group" aria-label="Shown fields" className="p-3">
      <div className="mb-2 text-mini text-ink-faint">Shown fields</div>
      <div className="flex flex-wrap gap-1.5">
        {availableShownFields(context).map((field) => {
          const isShown = shown.includes(field);
          return (
            <button
              key={field}
              type="button"
              aria-pressed={isShown}
              onClick={() => onChange({ fields: isShown ? shown.filter((own) => own !== field) : [...shown, field] })}
              className={`h-6 max-w-full truncate rounded-md border px-2 text-mini ${isShown ? 'border-line-strong bg-active text-ink' : 'border-line text-ink-faint hover:text-ink'}`}
            >
              {describeField(field, context).label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function choiceOf<Value extends Grouping | Ordering>(value: Value, context: ListContext): Choice<Value> {
  if (value === 'manual') {
    return { value, label: 'Manual' };
  }
  if (value === 'none') {
    return { value, label: 'No grouping' };
  }
  return { value, ...describeField(value, context) };
}

function DirectionButton(props: { orderBy: Ordering; isReversed: boolean; context: ListContext; onChange(isReversed: boolean): void }) {
  const { orderBy, isReversed, context, onChange } = props;
  const direction = sortedBy({ orderBy, isReversed }, orderBy) ?? 'ascending';
  return (
    <IconButton label={`${directionLabel(orderBy, direction, context)}, reverse`} onClick={() => onChange(!isReversed)}>
      {direction === 'ascending' ? <ArrowUpNarrowWide size={14} /> : <ArrowDownNarrowWide size={14} />}
    </IconButton>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex h-7 items-center gap-1">
      <span className="flex-1 whitespace-nowrap text-ink-muted">{label}</span>
      {children}
    </div>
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

export function Toggle({ label, isOn, onChange }: { label: string; isOn: boolean; onChange(isOn: boolean): void }) {
  return (
    <label className="flex h-7 items-center justify-between gap-3 pr-1.5">
      <span className="text-ink-muted">{label}</span>
      <input type="checkbox" role="switch" checked={isOn} onChange={(event) => onChange(event.target.checked)} className="peer sr-only" />
      <span className="relative h-4 w-7 rounded-full bg-line-strong transition-colors peer-checked:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent after:absolute after:top-0.5 after:left-0.5 after:size-3 after:rounded-full after:bg-white after:transition-transform peer-checked:after:translate-x-3" />
    </label>
  );
}
