import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import { Button, IconButton } from '../ui/button.tsx';
import { Menu } from '../ui/menu.tsx';
import type { Display } from './display.ts';
import { describeField } from './fields.tsx';
import { hasManyValues } from './filtering.ts';
import { labelOfTyped } from './typed-values.ts';
import { ConditionMenu } from './filter-menu.tsx';
import type { AddingFilter } from './filter-menu.tsx';
import { useValueOptions } from './filter-values.tsx';
import { NO_FILTER, OPERATORS, isGroup, otherMatch, replacedRule, tokenOf, withOtherJoiner, withOtherJoinerInGroup } from './filters.ts';
import type { Condition, Filter, Match, Operator, Place, Rule } from './filters.ts';
import type { ListContext } from './properties.ts';

const NAMED_VALUES = 2;
const WORD = { all: 'and', any: 'or' };

export interface FilterBarProps {
  filter: Filter;
  context: ListContext;
  hiddenClosed: number;
  isSearching: boolean;
  onAdd(adding: AddingFilter): void;
  onChange(change: Partial<Display>): void;
}

export function FilterBar({ filter, context, hiddenClosed, isSearching, onAdd, onChange }: FilterBarProps) {
  const { match, rules } = filter;
  const change = (filters: Filter) => onChange({ filters });
  const replace = (index: number, rule: Rule) => change(replacedRule(filter, index, rule));
  const hidden = hiddenClosed > 0 && (
    <Button variant="ghost" className="ml-auto h-6 px-2 font-normal" onClick={() => onChange({ closed: 'all' })}>
      {hiddenClosed} completed hidden <span className="font-medium text-ink">Show</span>
    </Button>
  );
  if (rules.length === 0) {
    return isSearching && hidden ? <div className="flex shrink-0 border-b border-line px-4 py-1 text-mini">{hidden}</div> : null;
  }
  return (
    <div
      role="group"
      aria-label="Filters"
      className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line px-4 py-2 text-mini"
    >
      {rules.map((rule, index) => (
        <div key={index} className="flex max-w-full flex-wrap items-center gap-1.5">
          {index > 0 && <Joiner match={match} onToggle={() => change(withOtherJoiner(filter, index))} />}
          {isGroup(rule) ? (
            <div
              role="group"
              aria-label="Group of conditions"
              className="flex flex-wrap items-center gap-1.5 rounded-lg bg-active px-1.5 py-1"
            >
              {rule.conditions.map((condition, position) => (
                <div key={position} className="flex items-center gap-1.5">
                  {position > 0 && (
                    <Joiner match={otherMatch(match)} onToggle={() => change(withOtherJoinerInGroup(filter, index, position))} />
                  )}
                  <FilterChip
                    condition={condition}
                    context={context}
                    onChange={(next) => replace(index, { conditions: rule.conditions.with(position, next) })}
                  />
                </div>
              ))}
              <AddButton label="Add to the group" place={{ kind: 'group', index }} onAdd={onAdd} />
            </div>
          ) : (
            <FilterChip condition={rule} context={context} onChange={(next) => replace(index, next)} />
          )}
        </div>
      ))}
      <AddButton label="Add a filter" place={{ kind: 'top' }} onAdd={onAdd} />
      <Button variant="ghost" className="h-6 px-2" onClick={() => change(NO_FILTER)}>
        Clear
      </Button>
      {hidden}
    </div>
  );
}

function AddButton({ label, place, onAdd }: { label: string; place: Place; onAdd: FilterBarProps['onAdd'] }) {
  return (
    <IconButton
      label={label}
      data-add-filter={place.kind}
      className="size-6"
      onClick={(event) => onAdd({ anchor: event.currentTarget, place })}
    >
      <Plus size={13} />
    </IconButton>
  );
}

function Joiner({ match, onToggle }: { match: Match; onToggle(): void }) {
  const other = WORD[otherMatch(match)];
  return (
    <button
      type="button"
      title={`${match === 'all' ? 'Both must be true' : 'One of them is enough'}. Click to use "${other}"`}
      aria-label={`Joined with ${WORD[match]}, change to ${other}`}
      onClick={onToggle}
      className="h-6 rounded-md px-1 text-ink-faint hover:bg-active hover:text-ink"
    >
      {WORD[match]}
    </button>
  );
}

function FilterChip({
  condition,
  context,
  onChange,
}: {
  condition: Condition;
  context: ListContext;
  onChange(condition: Condition): void;
}) {
  const [anchor, setAnchor] = useState<Element | null>(null);
  const [isEmptied, setEmptied] = useState(false);
  const [operatorAnchor, setOperatorAnchor] = useState<Element | null>(null);
  const { field, operator, values } = condition;
  const known = useValueOptions(context)(field);
  const { label, icon } = describeField(field, context.properties);
  const chosen = values.map(
    (value) => known.find(({ id }) => id === value) ?? { id: value, label: labelOfTyped(field, value, context), icon: undefined },
  );
  const names = chosen.map((option) => option.label);
  const canHaveAll = hasManyValues(field, context) && values.length > 1;
  const wording = operatorLabel(operator, values);
  const part = 'flex h-6 items-center gap-1.5 px-2 whitespace-nowrap hover:bg-active focus-visible:-outline-offset-2';
  return (
    <div className="flex max-w-full items-center divide-x divide-line-strong overflow-hidden rounded-md border border-line-strong bg-panel text-ink-muted">
      <span className="flex h-6 items-center gap-1.5 px-2 whitespace-nowrap">
        {icon}
        {label}
      </span>
      <button
        type="button"
        aria-label={`${label} ${wording}, change`}
        data-popover={operatorAnchor ? '' : undefined}
        className={part}
        onClick={(event) => {
          if (canHaveAll) {
            setOperatorAnchor(operatorAnchor ? null : event.currentTarget);
          } else {
            onChange({ field, operator: operator === 'isNot' ? 'is' : 'isNot', values });
          }
        }}
      >
        {wording}
      </button>
      <button
        type="button"
        aria-label={`${label}: ${names.join(', ')}`}
        title={names.join(', ')}
        data-popover={anchor ? '' : undefined}
        className={`${part} min-w-0 text-ink`}
        onClick={(event) => setAnchor(anchor ? null : event.currentTarget)}
      >
        {chosen.length === 1 ? chosen[0]?.icon : null}
        <span className="max-w-72 truncate">{names.slice(0, NAMED_VALUES).join(', ')}</span>
        {names.length > NAMED_VALUES && <span className="text-ink-faint">+{names.length - NAMED_VALUES}</span>}
      </button>
      <button
        type="button"
        aria-label={`Remove the filter ${label}`}
        className={part}
        onClick={() => onChange({ field, operator, values: [] })}
      >
        <X size={12} />
      </button>
      {anchor && (
        <ConditionMenu
          anchor={anchor}
          placement="bottom-start"
          condition={isEmptied ? { field, operator, values: [] } : condition}
          context={context}
          onChange={(next) => {
            setEmptied(next.values.length === 0);
            if (next.values.length > 0) {
              onChange(next);
            }
          }}
          onClose={() => {
            setAnchor(null);
            if (isEmptied) {
              onChange({ field, operator, values: [] });
            }
          }}
        />
      )}
      {operatorAnchor && (
        <Menu
          isPlain
          anchor={operatorAnchor}
          placeholder={`${label}...`}
          options={OPERATORS.map((id) => ({ id, label: operatorLabel(id, values), checked: id === operator }))}
          onChoose={(id) => {
            const next = OPERATORS.find((candidate) => candidate === id);
            if (next) {
              onChange({ field, operator: next, values });
            }
          }}
          onClose={() => setOperatorAnchor(null)}
        />
      )}
    </div>
  );
}

function operatorLabel(operator: Operator, values: string[]): string {
  if (values.some((value) => tokenOf(value).kind === 'text')) {
    return operator === 'isNot' ? 'does not contain' : 'contains';
  }
  const isOne = values.length === 1;
  switch (operator) {
    case 'is':
      return isOne ? 'is' : 'is any of';
    case 'isNot':
      return isOne ? 'is not' : 'is none of';
    case 'hasAll':
      return isOne ? 'is' : 'has all of';
  }
}
