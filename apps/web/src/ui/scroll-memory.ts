import { useLayoutEffect, useState } from 'react';
import type { RefObject } from 'react';
import { z } from 'zod';
import { keptInTab } from './storage.ts';

const GROWING_MS = 2_000;
const ISSUE_PATH = '/issue/';

const offsetsSchema = z.object({ top: z.number(), left: z.number() });
const visibleRowSchema = z.object({ taskId: z.string(), groupId: z.string(), y: z.number() });
const placeSchema = offsetsSchema.extend({ rows: z.array(visibleRowSchema) });

type Offsets = z.infer<typeof offsetsSchema>;
type Place = z.infer<typeof placeSchema>;
export type VisibleRow = z.infer<typeof visibleRowSchema>;
type FindTop = (rows: VisibleRow[]) => number | undefined;

const START: Offsets = { top: 0, left: 0 };
const currentPlaces = new Map<string, () => Place>();
const places: Map<string, Place> = new Map<string, Place>(
  keptInTab('places', z.array(z.tuple([z.string(), placeSchema])), () => {
    currentPlaces.forEach((read, key) => places.set(key, read()));
    return [...places];
  }),
);
let path = location.pathname;
let isReturning = performance.getEntriesByType('navigation').some((entry) => 'type' in entry && entry.type !== 'navigate');

window.addEventListener('popstate', () => {
  path = location.pathname;
  isReturning = true;
});
window.addEventListener('pushState', () => {
  isReturning = path.startsWith(ISSUE_PATH) && !location.pathname.startsWith(ISSUE_PATH);
  path = location.pathname;
});
window.addEventListener('replaceState', () => {
  path = location.pathname;
});

export function isReturningToPage(): boolean {
  return isReturning;
}

export function usePageKey(): string {
  return useState(() => location.pathname)[0];
}

export function useScrollMemory(ref: RefObject<HTMLElement | null>, key: string, findTop?: FindTop): Offsets {
  const [initial] = useState(() => offsetsFor(key, findTop));
  useLayoutEffect(() => {
    const area = ref.current;
    if (!area) {
      return;
    }
    let latest = offsetsFor(key, findTop);
    const stopRestoring = restore(area, latest);
    const follow = () => {
      latest = { top: area.scrollTop, left: area.scrollLeft };
    };
    area.addEventListener('scroll', follow, { passive: true });
    const read = () => ({ ...latest, rows: visibleRowsIn(area) });
    currentPlaces.set(key, read);
    return () => {
      stopRestoring?.();
      area.removeEventListener('scroll', follow);
      currentPlaces.delete(key);
      places.set(key, read());
    };
  }, [ref, key]);
  return initial;
}

function offsetsFor(key: string, findTop: FindTop | undefined): Offsets {
  const place = isReturning ? places.get(key) : undefined;
  return place ? { top: findTop?.(place.rows) ?? place.top, left: place.left } : START;
}

function visibleRowsIn(area: HTMLElement): VisibleRow[] {
  const { top, bottom } = area.getBoundingClientRect();
  return [...area.querySelectorAll<HTMLElement>('[role=row][data-task-id]')].flatMap((row) => {
    const { taskId, groupId } = row.dataset;
    const bounds = row.getBoundingClientRect();
    const isVisible = bounds.top >= top && bounds.bottom <= bottom;
    return isVisible && taskId !== undefined && groupId !== undefined ? [{ taskId, groupId, y: bounds.top - top }] : [];
  });
}

function restore(area: HTMLElement, place: Offsets): (() => void) | undefined {
  const apply = () => {
    area.scrollTo({ top: place.top, left: place.left, behavior: 'instant' });
    return Math.abs(area.scrollTop - place.top) <= 1 && Math.abs(area.scrollLeft - place.left) <= 1;
  };
  if (apply()) {
    return undefined;
  }
  const stop = new AbortController();
  const growth = new ResizeObserver(() => apply() && stop.abort());
  [...area.children].forEach((child) => growth.observe(child));
  const timer = setTimeout(() => stop.abort(), GROWING_MS);
  stop.signal.addEventListener('abort', () => {
    growth.disconnect();
    clearTimeout(timer);
  });
  for (const type of ['wheel', 'pointerdown', 'keydown', 'touchstart']) {
    window.addEventListener(type, () => stop.abort(), { signal: stop.signal, passive: true, capture: true });
  }
  return () => stop.abort();
}
