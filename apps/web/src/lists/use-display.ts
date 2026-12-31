import { parseDisplay } from '@vinyasa/lists';
import type { Display } from '@vinyasa/lists';
import { useMemo } from 'react';
import { SharedValue, useSharedValue } from '../ui/keyed-state.ts';
import { readStored, writeStored } from '../ui/storage.ts';

const displays = new Map<string, SharedValue<Display>>();

function displayFor(key: string, fallback: Display): SharedValue<Display> {
  const known = displays.get(key);
  if (known) {
    return known;
  }
  const created = new SharedValue(parseDisplay(readStored(`display.${key}`), fallback));
  created.subscribe(() => writeStored(`display.${key}`, JSON.stringify(created.value)));
  displays.set(key, created);
  return created;
}

export function useDisplay(key: string, fallback: Display): [Display, (change: Partial<Display>) => void] {
  const shared = useMemo(() => displayFor(key, fallback), [key]);
  const display = useSharedValue(shared);
  return [display, (change) => shared.set({ ...shared.value, ...change })];
}
