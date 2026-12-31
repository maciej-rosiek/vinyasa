import type { LineComment, PullRequest } from '@vinyasa/core';
import { z } from 'zod';
import { SharedValue, useSharedValue } from '../ui/keyed-state.ts';
import { readStored, writeStored } from '../ui/storage.ts';

const draftSchema = z.object({
  id: z.string(),
  path: z.string(),
  line: z.number(),
  side: z.enum(['old', 'new']),
  body: z.string(),
});
const draftsSchema = z.array(draftSchema).catch([]);

export type DraftComment = z.infer<typeof draftSchema>;

const known = new Map<string, SharedValue<DraftComment[]>>();

function draftsOf({ id }: Pick<PullRequest, 'id'>): SharedValue<DraftComment[]> {
  const existing = known.get(id);
  if (existing) {
    return existing;
  }
  const key = `review.${id}`;
  const drafts = new SharedValue(parse(readStored(key)));
  drafts.subscribe(() => writeStored(key, drafts.value.length === 0 ? '' : JSON.stringify(drafts.value)));
  known.set(id, drafts);
  return drafts;
}

function parse(stored: string | null): DraftComment[] {
  try {
    return draftsSchema.parse(JSON.parse(stored || '[]'));
  } catch {
    return [];
  }
}

export function useDrafts(pullRequest: Pick<PullRequest, 'id'>): DraftComment[] {
  return useSharedValue(draftsOf(pullRequest));
}

export function addDraft(pullRequest: PullRequest, comment: LineComment): void {
  const drafts = draftsOf(pullRequest);
  drafts.set([...drafts.value, { id: crypto.randomUUID(), ...comment }]);
}

export function changeDraft(pullRequest: PullRequest, id: string, body: string): void {
  const drafts = draftsOf(pullRequest);
  drafts.set(drafts.value.map((draft) => (draft.id === id ? { ...draft, body } : draft)));
}

export function removeDrafts(pullRequest: PullRequest, ids: readonly string[]): void {
  const drafts = draftsOf(pullRequest);
  drafts.set(drafts.value.filter(({ id }) => !ids.includes(id)));
}
