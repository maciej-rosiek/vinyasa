import { SharedValue } from '../ui/keyed-state.ts';

const NOTHING: ReadonlySet<string> = new Set();

export const selection = new SharedValue<ReadonlySet<string>>(NOTHING);
export const highlighted = new SharedValue<string | null>(null);
export const openedTask = new SharedValue<string | null>(null);
export const visibleTaskIds = new SharedValue<readonly string[]>([]);

export function targetIds(): string[] {
  if (selection.value.size > 0) {
    return [...selection.value];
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
  const ids = visibleTaskIds.value;
  const last = [...selection.value].at(-1) ?? highlighted.value ?? toId;
  const [from, to] = [ids.indexOf(last), ids.indexOf(toId)].toSorted((left, right) => left - right);
  if (from === undefined || to === undefined || from < 0) {
    toggleSelected(toId);
    return;
  }
  selection.set(new Set([...selection.value, ...ids.slice(from, to + 1)]));
}
