import { z } from 'zod';
import { SharedValue, useShared } from '../ui/keyed-state.ts';
import { keptInTab } from '../ui/storage.ts';

const foldingSchema = z.object({
  closedGroups: z.array(z.string()),
  trees: z.enum(['expanded', 'collapsed']).nullable(),
  toggledTrees: z.array(z.string()),
});

export type Folding = z.infer<typeof foldingSchema>;

const UNTOUCHED: Folding = { closedGroups: [], trees: null, toggledTrees: [] };

const foldings: SharedValue<ReadonlyMap<string, Folding>> = new SharedValue<ReadonlyMap<string, Folding>>(
  new Map(keptInTab('foldings', z.array(z.tuple([z.string(), foldingSchema])), () => [...foldings.value])),
);

export const shownTrees = new SharedValue({ hasExpanded: false, hasCollapsed: false });

export function useFolding(pageKey: string): Folding {
  return useShared(foldings, (all) => all.get(pageKey) ?? UNTOUCHED);
}

export function changeFolding(pageKey: string, change: (folding: Folding) => Partial<Folding>): void {
  const current = foldings.value.get(pageKey) ?? UNTOUCHED;
  foldings.set(new Map([...foldings.value, [pageKey, { ...current, ...change(current) }]]));
}

export function toggledIn(ids: readonly string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((own) => own !== id) : [...ids, id];
}
