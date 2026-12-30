import { Check } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { Popover } from './popover.tsx';
import type { Anchor } from './popover.tsx';

const MAX_VISIBLE_OPTIONS = 120;

export interface MenuOption {
  id: string;
  label: string;
  icon?: ReactNode;
  hint?: string;
  keywords?: string;
  checked?: boolean;
  separated?: boolean;
}

export interface MenuProps {
  anchor: Anchor;
  options: MenuOption[];
  placeholder?: string;
  shortcut?: string;
  isMultiple?: boolean;
  keepOpen?: boolean;
  placement?: 'bottom-start' | 'bottom-end' | 'right-start';
  optionsFor?: (query: string) => MenuOption[];
  onChoose(id: string): void;
  onClose(): void;
}

export function matches(text: string, query: string): boolean {
  const lower = text.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => lower.includes(word));
}

export function Menu(props: MenuProps) {
  const {
    anchor,
    options,
    placeholder,
    shortcut,
    isMultiple = false,
    keepOpen = isMultiple,
    placement = 'bottom-start',
    optionsFor,
    onChoose,
    onClose,
  } = props;
  const [query, setQuery] = useState('');
  const [highlighted, setHighlighted] = useState(() =>
    Math.max(
      0,
      options.findIndex(({ checked }) => checked),
    ),
  );
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const restoreRef = useRef<Element | null>(null);

  const visible = useMemo(() => {
    const found = query === '' ? options : options.filter(({ label, keywords = '' }) => matches(`${label} ${keywords}`, query));
    return [...found, ...(optionsFor?.(query) ?? [])].slice(0, MAX_VISIBLE_OPTIONS);
  }, [options, optionsFor, query]);

  useEffect(() => {
    restoreRef.current = document.activeElement;
    inputRef.current?.focus({ preventScroll: true });
    return () => {
      if (restoreRef.current instanceof HTMLElement) {
        restoreRef.current.focus({ preventScroll: true });
      }
    };
  }, []);

  useEffect(() => {
    listRef.current?.querySelector('[data-highlighted]')?.scrollIntoView({ block: 'nearest' });
  }, [highlighted]);

  function choose(option: MenuOption | undefined): void {
    if (!option) {
      return;
    }
    onChoose(option.id);
    if (!keepOpen) {
      onClose();
    }
  }

  function onKeyDown(event: KeyboardEvent): void {
    event.stopPropagation();
    const isNumber = query === '' && /^[1-9]$/.test(event.key) && !event.metaKey && !event.ctrlKey;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setHighlighted((current) => (current + step + visible.length) % Math.max(1, visible.length));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      choose(visible[highlighted]);
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      onClose();
    } else if (isNumber && options.length < 10) {
      event.preventDefault();
      choose(visible[Number(event.key) - 1]);
    }
  }

  return (
    <Popover anchor={anchor} onClose={onClose} placement={placement} className="w-60">
      <div onKeyDown={onKeyDown}>
        <div className="flex items-center gap-2 border-b border-line px-3 py-2">
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setHighlighted(0);
            }}
            placeholder={placeholder ?? 'Search...'}
            aria-label={placeholder ?? 'Search'}
            role="combobox"
            aria-expanded="true"
            className="w-full bg-transparent placeholder:text-ink-faint"
          />
          {shortcut !== undefined && <Key>{shortcut}</Key>}
        </div>
        <div ref={listRef} role="listbox" className="max-h-[min(20rem,calc(var(--available-height)-3rem))] overflow-y-auto p-1">
          {visible.length === 0 && <div className="px-2.5 py-2 text-ink-faint">Nothing found</div>}
          {visible.map((option, index) => (
            <div key={option.id}>
              {option.separated === true && index > 0 && <div className="mx-1 my-1 border-t border-line" />}
              <div
                role="option"
                aria-selected={option.checked === true}
                data-highlighted={index === highlighted ? '' : undefined}
                onPointerMove={() => index !== highlighted && setHighlighted(index)}
                onClick={() => choose(option)}
                className="flex h-8 items-center gap-2.5 rounded-md px-2.5 data-highlighted:bg-active"
              >
                {option.icon !== undefined && <span className="flex w-4.5 shrink-0 justify-center">{option.icon}</span>}
                <span className="min-w-0 flex-1 truncate">{option.label}</span>
                {option.checked === true && <Check size={14} className="shrink-0 text-ink-muted" />}
                {option.hint !== undefined && <span className="shrink-0 text-mini text-ink-faint">{option.hint}</span>}
              </div>
            </div>
          ))}
        </div>
      </div>
    </Popover>
  );
}

export function Key({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-4.5 min-w-4.5 shrink-0 items-center justify-center rounded border border-line-strong px-1 font-sans text-micro text-ink-faint">
      {children}
    </kbd>
  );
}
