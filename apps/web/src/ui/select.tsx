import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Menu } from './menu.tsx';

const SEARCHABLE_FROM = 9;

export interface Choice<Value extends string> {
  value: Value;
  label: string;
  icon?: ReactNode;
}

export function Select<Value extends string>(props: {
  label: string;
  value: Value;
  choices: Choice<Value>[];
  onChange(value: Value): void;
}) {
  const { label, value, choices, onChange } = props;
  const [anchor, setAnchor] = useState<Element | null>(null);
  const current = choices.find((choice) => choice.value === value);
  return (
    <>
      <button
        type="button"
        aria-label={`${label}: ${current?.label ?? ''}`}
        aria-haspopup="listbox"
        data-popover={anchor ? '' : undefined}
        onClick={(event) => setAnchor(anchor ? null : event.currentTarget)}
        className="flex h-7 min-w-0 items-center gap-1.5 rounded-md px-2 text-ink hover:bg-active"
      >
        <span className="truncate">{current?.label}</span>
        <ChevronDown size={12} className="shrink-0 text-ink-faint" />
      </button>
      {anchor && (
        <Menu
          anchor={anchor}
          placement="bottom-end"
          placeholder={`${label}...`}
          isPlain={choices.length < SEARCHABLE_FROM}
          options={choices.map((choice) => ({
            id: choice.value,
            label: choice.label,
            icon: choice.icon,
            checked: choice.value === value,
          }))}
          onChoose={(id) => {
            const chosen = choices.find((choice) => choice.value === id);
            if (chosen) {
              onChange(chosen.value);
            }
          }}
          onClose={() => setAnchor(null)}
        />
      )}
    </>
  );
}
