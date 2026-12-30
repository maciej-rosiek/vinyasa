import { positionAmongSiblings } from '@vinyasa/core';
import type { Task } from '@vinyasa/core';
import { z } from 'zod';
import type { Store } from '../replica/index.ts';
import { SharedValue } from '../ui/keyed-state.ts';
import { keptInTab } from '../ui/storage.ts';
import type { Display } from './display.ts';
import type { TaskGroup } from './grouping.ts';
import type { SearchMatches } from './list-search.ts';

const TREE_GROUP = 'tree/';
export const MAX_DEPTH = 8;

export type Branch = 'expanded' | 'collapsed';

export interface TreeRow {
  task: Task;
  groupId: string;
  depth: number;
  branch: Branch | null;
  isLoading: boolean;
}

export interface TreeState {
  toggled: ReadonlySet<string>;
  loaded: ReadonlySet<string>;
  found: SearchMatches | null;
}

export const toggledTrees: SharedValue<ReadonlySet<string>> = new SharedValue<ReadonlySet<string>>(
  new Set(keptInTab('trees', z.array(z.string()), () => [...toggledTrees.value])),
);
export const toggledFoundTrees = new SharedValue<ReadonlySet<string>>(new Set());
export const loadedTrees = new SharedValue<ReadonlySet<string>>(new Set());

export function toggleTree(taskId: string): void {
  toggledTrees.set(toggled(toggledTrees.value, taskId));
}

export function toggleFoundTree(taskId: string): void {
  toggledFoundTrees.set(toggled(toggledFoundTrees.value, taskId));
}

export function foldFoundTrees(): void {
  toggledFoundTrees.set(new Set());
}

function toggled(ids: ReadonlySet<string>, taskId: string): ReadonlySet<string> {
  const next = new Set(ids);
  if (!next.delete(taskId)) {
    next.add(taskId);
  }
  return next;
}

export function markLoaded(taskId: string): void {
  loadedTrees.set(new Set([...loadedTrees.value, taskId]));
}

export function isTreeGroup(groupId: string): boolean {
  return groupId.startsWith(TREE_GROUP);
}

export function hasTrees({ subIssues, layout }: Display, groups: TaskGroup[]): boolean {
  return subIssues === 'nested' && layout !== 'board' && groups.some(({ tasks }) => tasks.some(({ childCount }) => childCount > 0));
}

export function treeRows(
  { id: groupId, tasks }: TaskGroup,
  store: Store,
  display: Display,
  { toggled: toggledIds, loaded, found }: TreeState,
): TreeRow[] {
  if (display.subIssues !== 'nested') {
    return tasks.map((task) => ({ task, groupId, depth: 0, branch: null, isLoading: false }));
  }
  const listedIds = new Set(tasks.map(({ id }) => id));
  const rowsOf = (task: Task, ownGroupId: string, depth: number): TreeRow[] => {
    if (task.childCount === 0 || depth === MAX_DEPTH) {
      return [{ task, groupId: ownGroupId, depth, branch: null, isLoading: false }];
    }
    const known = sortedChildren(store, task.id);
    const matching = found === null ? [] : known.filter(({ id }) => found.shownBelowIds.has(id));
    const isExpanded = (found === null ? display.expandsSubIssues : matching.length > 0) !== toggledIds.has(task.id);
    const children = !isExpanded ? [] : matching.length > 0 ? matching : known;
    const isLoading = isExpanded && matching.length === 0 && children.length < task.childCount && !loaded.has(task.id);
    return [
      { task, groupId: ownGroupId, depth, branch: isExpanded ? 'expanded' : 'collapsed', isLoading },
      ...children.flatMap((child) => rowsOf(child, `${TREE_GROUP}${groupId}/${task.id}`, depth + 1)),
    ];
  };
  return tasks.filter((task) => !hasListedAncestor(store, task, listedIds)).flatMap((task) => rowsOf(task, groupId, 0));
}

export function sortedChildren(store: Store, parentId: string): Task[] {
  return store.childrenOf(parentId).toSorted((left, right) => positionAmongSiblings(left) - positionAmongSiblings(right));
}

export function hasListedAncestor(store: Store, task: Task, listedIds: ReadonlySet<string>): boolean {
  let parentId = task.parentId;
  for (let depth = 0; parentId !== null && depth < MAX_DEPTH; depth += 1) {
    if (listedIds.has(parentId)) {
      return true;
    }
    parentId = store.get('task', parentId)?.parentId ?? null;
  }
  return false;
}
