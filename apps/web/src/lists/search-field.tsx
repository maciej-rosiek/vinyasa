import { LoaderCircle, Search, X } from 'lucide-react';
import { useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { z } from 'zod';
import { highlighted, visibleTaskIds } from '../tasks/targets.ts';
import { IconButton } from '../ui/button.tsx';
import { isReturningToPage, usePageKey } from '../ui/scroll-memory.ts';
import { useShortcuts } from '../ui/shortcuts.ts';
import { keptInTab } from '../ui/storage.ts';
import { foldFoundTrees } from './trees.ts';

const queries: Map<string, string> = new Map<string, string>(
  keptInTab('queries', z.array(z.tuple([z.string(), z.string()])), () => [...queries]),
);

export function useListQuery(): [string, (query: string) => void] {
  const pageKey = usePageKey();
  const [query, setQuery] = useState(() => (isReturningToPage() ? (queries.get(pageKey) ?? '') : ''));
  return [
    query,
    (next) => {
      queries.set(pageKey, next);
      foldFoundTrees();
      setQuery(next);
    },
  ];
}

export function SearchField({ query, isLoading, onChange }: { query: string; isLoading: boolean; onChange(query: string): void }) {
  const [isOpen, setOpen] = useState(query !== '');
  const inputRef = useRef<HTMLInputElement>(null);
  const open = () => {
    setOpen(true);
    inputRef.current?.select();
  };
  useShortcuts({ 'mod+f': open });

  if (!isOpen && query === '') {
    return (
      <IconButton label="Search this list (Ctrl F)" onClick={open}>
        <Search size={15} />
      </IconButton>
    );
  }

  function close(): void {
    onChange('');
    setOpen(false);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    const [first] = visibleTaskIds.value;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if ((event.key === 'Enter' || event.key === 'ArrowDown') && first !== undefined) {
      event.preventDefault();
      event.stopPropagation();
      highlighted.set(first);
      event.currentTarget.blur();
    }
  }

  return (
    <label className="flex h-7 w-64 min-w-28 shrink items-center gap-2 rounded-md border border-line-strong bg-raised pr-1 pl-2 text-ink-faint focus-within:border-accent">
      {isLoading ? <LoaderCircle size={14} className="shrink-0 animate-spin" /> : <Search size={14} className="shrink-0" />}
      <input
        ref={inputRef}
        autoFocus={query === ''}
        aria-label="Search this list"
        placeholder="Search this list..."
        title={isLoading ? 'Still loading sub-issues' : undefined}
        value={query}
        onChange={(event) => onChange(event.target.value)}
        onBlur={() => setOpen(query !== '')}
        onKeyDown={onKeyDown}
        className="min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-ink-faint"
      />
      <button
        type="button"
        aria-label="Clear the search"
        onClick={close}
        className="flex size-5 items-center justify-center rounded hover:bg-active"
      >
        <X size={13} />
      </button>
    </label>
  );
}
