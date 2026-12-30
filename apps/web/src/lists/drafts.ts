import { SharedValue, useSharedValue } from '../ui/keyed-state.ts';
import type { Display } from './display.ts';

type Draft = Partial<Display>;

const drafts = new SharedValue<ReadonlyMap<string, Draft>>(new Map());

export function useDraft(viewId: string): Draft | undefined {
  return useSharedValue(drafts).get(viewId);
}

export function changeDraft(viewId: string, change: Draft): void {
  drafts.set(new Map([...drafts.value, [viewId, { ...drafts.value.get(viewId), ...change }]]));
}

export function discardDraft(viewId: string): void {
  drafts.set(new Map([...drafts.value].filter(([id]) => id !== viewId)));
}
