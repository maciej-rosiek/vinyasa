import { Check } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { Popover } from './popover.tsx';
import type { Anchor } from './popover.tsx';

const MAX_VISIBLE_OPTIONS = 120;

export interface MenuOption {
  id: string;
  label: string;
  icon?: ReactNode;
  hint?: string;
  detail?: string;
  trailing?: ReactNode;
  section?: string;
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
  isPlain?: boolean;
  emptyMessage?: string;
  placement?: 'bottom-start' | 'bottom-end' | 'right-start';
  optionsFor?: (query: string) => MenuOption[];
  onChoose(id: string): void;
  onBack?(): void;
  onClose(): void;
}

export function matches(text: string, query: string): boolean {
  const lower = text.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => lower.includes(word));
}

export function closenessOf({ label }: Pick<MenuOption, 'label'>, query: string): number {
  const [text, words] = [label.toLowerCase(), query.trim().toLowerCase()];
  if (text.startsWith(words)) {
    return 0;
  }
  if (text.includes(` ${words}`)) {
    return 1;
  }
  return matches(label, query) ? 2 : 3;
}

function searched(options: MenuOption[], query: string): MenuOption[] {
  return options
    .filter(({ label, keywords = '' }) => matches(`${label} ${keywords}`, query))
    .toSorted((left, right) => closenessOf(left, query) - closenessOf(right, query));
}

export function Menu(props: MenuProps) {
  const {
    anchor,
    options,
    placeholder,
    shortcut,
    isMultiple = false,
    keepOpen = isMultiple,
    isPlain = false,
    emptyMessage = 'Nothing found',
    placement = 'bottom-start',
    optionsFor,
    onChoose,
    onBack,
    onClose,
  } = props;
  const [query, setQuery] = useState('');
  const [highlighted, setHighlighted] = useState(() =>
    Math.max(
      0,
      options.findIndex(({ checked = false }) => checked !== isMultiple),
    ),
  );
  const id = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const restoreRef = useRef<Element | null>(null);

  const visible = useMemo(() => {
    const found = query === '' ? options : searched(options, query);
    const added = (optionsFor?.(query) ?? []).filter(({ id: addedId }) => !found.some((option) => option.id === addedId));
    return [...found, ...added].slice(0, MAX_VISIBLE_OPTIONS);
  }, [options, optionsFor, query]);

  useEffect(() => {
    restoreRef.current = document.activeElement;
    (inputRef.current ?? listRef.current)?.focus({ preventScroll: true });
    return () => {
      if (restoreRef.current instanceof HTMLElement && document.activeElement === document.body) {
        restoreRef.current.focus({ preventScroll: true });
      }
    };
  }, []);

  useEffect(() => {
    listRef.current?.querySelector('[data-highlighted]')?.scrollIntoView({ block: 'nearest' });
  }, [highlighted]);

  const isDetailed = options.some(({ detail }) => detail !== undefined);

  function choose(option: MenuOption | undefined): void {
    if (!option) {
      return;
    }
    onChoose(option.id);
    if (keepOpen) {
      inputRef.current?.select();
    } else {
      onClose();
    }
  }

  function onKeyDown(event: KeyboardEvent): void {
    event.stopPropagation();
    const isNumber = optionsFor === undefined && query === '' && /^[1-9]$/.test(event.key) && !event.metaKey && !event.ctrlKey;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setHighlighted((current) => (current + step + visible.length) % Math.max(1, visible.length));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      choose(visible[highlighted]);
    } else if (event.key === 'Backspace' && query === '' && onBack) {
      event.preventDefault();
      onBack();
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      onClose();
    } else if (isNumber && options.length < 10) {
      event.preventDefault();
      choose(visible[Number(event.key) - 1]);
    }
  }

  return (
    <Popover anchor={anchor} onClose={onClose} placement={placement} className={isDetailed ? 'w-88 max-w-[calc(100vw-1rem)]' : 'w-60'}>
      <div onKeyDown={onKeyDown}>
        {!isPlain && (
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
              aria-controls={id}
              aria-activedescendant={visible[highlighted] && `${id}-${highlighted}`}
              className="w-full bg-transparent placeholder:text-ink-faint"
            />
            {shortcut !== undefined && <Key>{shortcut}</Key>}
          </div>
        )}
        <div
          ref={listRef}
          id={id}
          role="listbox"
          tabIndex={-1}
          aria-label={placeholder}
          aria-activedescendant={isPlain && visible[highlighted] ? `${id}-${highlighted}` : undefined}
          onMouseDown={(event) => event.preventDefault()}
          className="max-h-[min(24rem,calc(var(--available-height)-3rem))] overflow-y-auto p-1"
        >
          {visible.length === 0 && <div className="px-2.5 py-2 text-ink-faint">{emptyMessage}</div>}
          {visible.map((option, index) => (
            <div key={option.id}>
              {option.separated === true && index > 0 && <div className="mx-1 my-1 border-t border-line" />}
              {query === '' && option.section !== undefined && option.section !== visible[index - 1]?.section && (
                <div className="px-2.5 pt-2 pb-1 text-mini font-medium text-ink-faint">{option.section}</div>
              )}
              <div
                role="option"
                id={`${id}-${index}`}
                aria-selected={option.checked === true}
                data-highlighted={index === highlighted ? '' : undefined}
                onPointerMove={() => index !== highlighted && setHighlighted(index)}
                onClick={() => choose(option)}
                className={`flex items-center gap-2.5 rounded-md px-2.5 data-highlighted:bg-active ${isDetailed ? 'min-h-8 py-1.5' : 'h-8'}`}
              >
                {option.icon !== undefined && <span className="flex w-4.5 shrink-0 justify-center">{option.icon}</span>}
                <span className="min-w-0 flex-1">
                  <span className={isDetailed ? 'line-clamp-2' : 'block truncate'}>{option.label}</span>
                  {option.detail !== undefined && option.detail !== '' && (
                    <span className="block truncate text-mini text-ink-faint">{option.detail}</span>
                  )}
                </span>
                {option.trailing}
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
    <kbd className="inline-flex h-4.5 min-w-4.5 shrink-0 whitespace-nowrap items-center justify-center rounded border border-line-strong px-1 font-sans text-micro text-ink-faint">
      {children}
    </kbd>
  );
}
