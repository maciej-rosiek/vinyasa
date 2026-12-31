import type { Display } from '@vinyasa/lists';
import { z } from 'zod';
import { SharedValue, useSharedValue } from '../ui/keyed-state.ts';
import { readStored, writeStored } from '../ui/storage.ts';

const STORAGE_KEY = 'view-drafts';

const draftsSchema = z.record(z.string(), z.record(z.string(), z.unknown())).catch({});

type Drafts = z.infer<typeof draftsSchema>;

const drafts = new SharedValue<Drafts>(storedDrafts());
drafts.subscribe(() => writeStored(STORAGE_KEY, JSON.stringify(drafts.value)));

function storedDrafts(): Drafts {
  try {
    return draftsSchema.parse(JSON.parse(readStored(STORAGE_KEY) ?? '{}'));
  } catch {
    return {};
  }
}

export function useDraft(viewId: string): Drafts[string] | undefined {
  return useSharedValue(drafts)[viewId];
}

export function changeDraft(viewId: string, change: Partial<Display>): void {
  drafts.set({ ...drafts.value, [viewId]: { ...drafts.value[viewId], ...change } });
}

export function discardDraft(viewId: string): void {
  const { [viewId]: _discarded, ...others } = drafts.value;
  drafts.set(others);
}
