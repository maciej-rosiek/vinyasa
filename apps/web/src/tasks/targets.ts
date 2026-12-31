import type { Direction } from '@vinyasa/lists';
import { SharedValue } from '../ui/keyed-state.ts';

const NOTHING: ReadonlySet<string> = new Set();

export const selection = new SharedValue<ReadonlySet<string>>(NOTHING);
export const highlighted = new SharedValue<string | null>(null);
export const hoveredGroupId = new SharedValue<string | null>(null);
export const openedTask = new SharedValue<string | null>(null);
export const steppedToTask = new SharedValue<string | null>(null);
export const visibleTaskIds = new SharedValue<readonly string[]>([]);

export interface Arrangement {
  taskIds: readonly string[];
  move(ids: string[], direction: Direction): void;
}

export const arrangement = new SharedValue<Arrangement | null>(null);

function listedIds(): readonly string[] {
  return openedTask.value === null ? visibleTaskIds.value : (arrangement.value?.taskIds ?? []);
}

export function selectedIds(): string[] {
  const listed = listedIds().filter((id) => selection.value.has(id));
  return [...new Set([...listed, ...selection.value])];
}

export function idsWithSelection(id: string): string[] {
  return selection.value.has(id) ? selectedIds() : [id];
}

export function targetIds(): string[] {
  if (selection.value.size > 0) {
    return selectedIds();
  }
  const id = openedTask.value ?? highlighted.value;
  return id === null ? [] : [id];
}

export function clearSelection(): void {
  selection.set(NOTHING);
}

export function toggleSelected(id: string): void {
  const next = new Set(selection.value);
  if (!next.delete(id)) {
    next.add(id);
  }
  selection.set(next);
}

export function selectRange(toId: string): void {
  const ids = listedIds();
  const last = [...selection.value].at(-1) ?? highlighted.value ?? toId;
  const [from, to] = [ids.indexOf(last), ids.indexOf(toId)].toSorted((left, right) => left - right);
  if (from === undefined || to === undefined || from < 0) {
    toggleSelected(toId);
    return;
  }
  selection.set(new Set([...selection.value, ...ids.slice(from, to + 1)]));
}
