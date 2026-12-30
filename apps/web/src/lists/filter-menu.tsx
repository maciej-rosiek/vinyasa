import { Parentheses } from 'lucide-react';
import { useState } from 'react';
import { Menu, matches } from '../ui/menu.tsx';
import type { MenuOption } from '../ui/menu.tsx';
import { describeField } from './fields.tsx';
import { fieldKind, hasManyValues } from './filtering.ts';
import { CUSTOM_RANGE, labelOfTyped, typedValueOptions, useValueOptions } from './filter-values.tsx';
import { FILTER_FIELDS, addedCondition, containing, rangeOf } from './filters.ts';
import type { Condition, Filter, FilterField, Place } from './filters.ts';
import type { ListContext } from './properties.ts';
import { RangeForm } from './range-form.tsx';

const NEW_GROUP = 'group';
const MIN_SUGGESTED_QUERY = 2;
const MAX_SUGGESTIONS = 8;

export interface AddingFilter {
  anchor: Element;
  place: Place;
}

export function AddFilterMenu(props: {
  adding: AddingFilter;
  filter: Filter;
  context: ListContext;
  onChange(filter: Filter): void;
  onClose(): void;
}) {
  const { adding, filter, context, onChange, onClose } = props;
  const [place, setPlace] = useState(adding.place);
  const [base, setBase] = useState(filter);
  const [draft, setDraft] = useState<Condition | null>(null);
  const optionsOf = useValueOptions(context);
  const placement = adding.anchor.closest('header') === null ? 'bottom-start' : 'bottom-end';
  const fields: FilterField[] = [
    ...FILTER_FIELDS.filter((field) => field !== 'project' || context.projectId === null),
    ...context.properties.keys(),
  ];
  const add = (from: Filter, condition: Condition) =>
    onChange(
      addedCondition(from, place, condition, fieldKind(condition.field, context) === 'choice' && !hasManyValues(condition.field, context)),
    );

  if (draft !== null) {
    return (
      <ConditionMenu
        anchor={adding.anchor}
        placement={placement}
        condition={draft}
        context={context}
        onChange={(next) => {
          setDraft(next);
          add(base, next);
        }}
        onBack={() => setDraft(null)}
        onClose={onClose}
      />
    );
  }

  const suggestions = new Map<string, Condition>();
  const suggested = (query: string): MenuOption[] => {
    const text = query.trim();
    if (text.length < MIN_SUGGESTED_QUERY) {
      return [];
    }
    const found = fields.flatMap((field) =>
      optionsOf(field)
        .filter(({ id, label, keywords = '' }) => id !== CUSTOM_RANGE && matches(`${label} ${keywords}`, text))
        .map(({ id, label, icon }) => ({ field, value: id, label, icon })),
    );
    const contains = { field: 'title' as const, value: containing(text), label: `Title contains "${text}"`, icon: undefined };
    return [...found.slice(0, MAX_SUGGESTIONS), contains].map(({ field, value, label, icon }) => {
      const id = `${field}/${value}`;
      suggestions.set(id, { field, operator: 'is', values: [value] });
      const described = describeField(field, context.properties);
      return { id, label, icon: icon ?? described.icon, hint: field === 'title' ? undefined : described.label };
    });
  };
  return (
    <Menu
      key={place.kind}
      keepOpen
      anchor={adding.anchor}
      placement={placement}
      placeholder={place.kind === 'top' ? 'Filter by...' : 'Add to the group...'}
      shortcut="F"
      options={[
        ...fields.map((id) => ({ id, ...describeField(id, context.properties) })),
        ...(place.kind === 'top' && filter.rules.length > 0
          ? [{ id: NEW_GROUP, label: 'Group of conditions', icon: <Parentheses size={14} />, separated: true }]
          : []),
      ]}
      optionsFor={suggested}
      onChoose={(id) => {
        const suggestion = suggestions.get(id);
        const field = fields.find((candidate) => candidate === id);
        if (suggestion) {
          add(filter, suggestion);
          onClose();
        } else if (field) {
          setBase(filter);
          setDraft({ field, operator: 'is', values: [] });
        } else {
          setPlace({ kind: 'newGroup' });
        }
      }}
      onBack={place.kind === 'newGroup' ? () => setPlace(adding.place) : undefined}
      onClose={onClose}
    />
  );
}

export function ConditionMenu(props: {
  anchor: Element;
  placement: 'bottom-start' | 'bottom-end';
  condition: Condition;
  context: ListContext;
  onChange(condition: Condition): void;
  onBack?(): void;
  onClose(): void;
}) {
  const { anchor, placement, condition, context, onChange, onBack, onClose } = props;
  const { field, operator, values } = condition;
  const [isCustom, setCustom] = useState(false);
  const known = useValueOptions(context)(field);
  const kind = fieldKind(field, context);
  const { label } = describeField(field, context.properties);
  const typed = values
    .filter((value) => !known.some(({ id }) => id === value))
    .map((value) => ({ id: value, label: labelOfTyped(field, value, context) }));
  const typedOptions = typedValueOptions(field, context);

  if (isCustom) {
    return (
      <RangeForm
        anchor={anchor}
        placement={placement}
        title={label}
        type={kind === 'day' ? 'date' : 'number'}
        onApply={(range) => {
          onChange({ field, operator, values: [...values, rangeOf(range)] });
          onClose();
        }}
        onClose={onClose}
      />
    );
  }
  return (
    <Menu
      isMultiple
      anchor={anchor}
      placement={placement}
      placeholder={{ choice: `${label}...`, day: 'Try: 10 days, jan 5', number: 'Type a number...', text: 'Contains...' }[kind]}
      emptyMessage={kind === 'text' ? `Type a part of the ${label.toLowerCase()}` : undefined}
      options={[...typed, ...known].map((option) => ({ ...option, checked: values.includes(option.id) }))}
      optionsFor={typedOptions && ((query) => typedOptions(query).filter(({ id }) => ![...typed, ...known].some((own) => own.id === id)))}
      onChoose={(id) => {
        if (id === CUSTOM_RANGE) {
          setCustom(true);
        } else {
          onChange({ field, operator, values: values.includes(id) ? values.filter((value) => value !== id) : [...values, id] });
        }
      }}
      onBack={onBack}
      onClose={onClose}
    />
  );
}
