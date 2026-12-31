import { positionAmongSiblings } from '@vinyasa/core';
import type { Task } from '@vinyasa/core';
import type { Records } from './records.ts';

export const MAX_DEPTH = 8;

export function sortedChildren(records: Records, parentId: string): Task[] {
  return records.childrenOf(parentId).toSorted((left, right) => positionAmongSiblings(left) - positionAmongSiblings(right));
}

export function hasListedAncestor(records: Records, task: Task, listedIds: ReadonlySet<string>): boolean {
  let parentId = task.parentId;
  for (let depth = 0; parentId !== null && depth < MAX_DEPTH; depth += 1) {
    if (listedIds.has(parentId)) {
      return true;
    }
    parentId = records.get('task', parentId)?.parentId ?? null;
  }
  return false;
}
