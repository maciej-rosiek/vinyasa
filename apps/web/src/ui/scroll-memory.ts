import { useLayoutEffect, useState } from 'react';
import type { RefObject } from 'react';

const GROWING_MS = 2_000;
const ISSUE_PATH = '/issue/';

interface Offsets {
  top: number;
  left: number;
}

export interface VisibleRow {
  taskId: string;
  groupId: string;
  y: number;
}

interface Place extends Offsets {
  rows: VisibleRow[];
}

type FindTop = (rows: VisibleRow[]) => number | undefined;

const START: Offsets = { top: 0, left: 0 };
const places = new Map<string, Place>();
let path = location.pathname;
let isReturning = false;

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
    return () => {
      stopRestoring?.();
      area.removeEventListener('scroll', follow);
      places.set(key, { ...latest, rows: visibleRowsIn(area) });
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
