import { MAX_DEPTH, sortedChildren, hasListedAncestor } from '@vinyasa/lists';
import type { Task } from '@vinyasa/core';
import type { Display, SearchMatches, TaskGroup } from '@vinyasa/lists';
import { z } from 'zod';
import type { Store } from '../replica/index.ts';
import { SharedValue } from '../ui/keyed-state.ts';
import { keptInTab } from '../ui/storage.ts';

const TREE_GROUP = 'tree/';

export type Branch = 'expanded' | 'collapsed';

export interface TreeRow {
  task: Task;
  groupId: string;
  toggleId: string;
  isContext: boolean;
  depth: number;
  branch: Branch | null;
  isLoading: boolean;
}

export interface TreeState {
  toggled: ReadonlySet<string>;
  loaded: ReadonlySet<string>;
  found: SearchMatches | null;
  folded: Branch | null;
}

export const toggledTrees: SharedValue<ReadonlySet<string>> = new SharedValue<ReadonlySet<string>>(
  new Set(keptInTab('trees', z.array(z.string()), () => [...toggledTrees.value])),
);
export const toggledFoundTrees = new SharedValue<ReadonlySet<string>>(new Set());
export const loadedTrees = new SharedValue<ReadonlySet<string>>(new Set());

export function toggleTree(toggleId: string): void {
  toggledTrees.set(toggled(toggledTrees.value, toggleId));
}

export function toggleFoundTree(toggleId: string): void {
  toggledFoundTrees.set(toggled(toggledFoundTrees.value, toggleId));
}

export function foldFoundTrees(): void {
  toggledFoundTrees.set(new Set());
}

function toggled(ids: ReadonlySet<string>, toggleId: string): ReadonlySet<string> {
  const next = new Set(ids);
  if (!next.delete(toggleId)) {
    next.add(toggleId);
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
  return (
    subIssues === 'nested' &&
    layout !== 'board' &&
    groups.some(({ tasks }) => tasks.some(({ childCount, parentId }) => childCount > 0 || parentId !== null))
  );
}

export function treeRows(
  { id: groupId, tasks }: TaskGroup,
  store: Store,
  display: Display,
  { toggled: toggledIds, loaded, found, folded }: TreeState,
): TreeRow[] {
  if (display.subIssues !== 'nested') {
    return tasks.map((task) => ({ task, groupId, toggleId: task.id, isContext: false, depth: 0, branch: null, isLoading: false }));
  }
  const isExpandedAtFirst = folded === null ? display.expandsSubIssues : folded === 'expanded';
  const listedIds = new Set(tasks.map(({ id }) => id));
  const rowsOf = (task: Task, ownGroupId: string, depth: number): TreeRow[] => {
    const row = { task, groupId: ownGroupId, toggleId: task.id, isContext: false, depth };
    if (task.childCount === 0 || depth === MAX_DEPTH) {
      return [{ ...row, branch: null, isLoading: false }];
    }
    const known = sortedChildren(store, task.id);
    const matching = found === null ? [] : known.filter(({ id }) => found.shownBelowIds.has(id));
    const isExpanded = (found === null ? isExpandedAtFirst : matching.length > 0) !== toggledIds.has(task.id);
    const children = !isExpanded ? [] : matching.length > 0 ? matching : known;
    const isLoading = isExpanded && matching.length === 0 && children.length < task.childCount && !loaded.has(task.id);
    return [
      { ...row, branch: isExpanded ? 'expanded' : 'collapsed', isLoading },
      ...children.flatMap((child) => rowsOf(child, `${TREE_GROUP}${groupId}/${task.id}`, depth + 1)),
    ];
  };
  const { roots, childrenOfContext } = withContext(
    tasks.filter((task) => !hasListedAncestor(store, task, listedIds)),
    store,
  );
  const contextGroupId = `${TREE_GROUP}context/${groupId}`;
  const rowsBelowContext = (task: Task, depth: number): TreeRow[] => {
    const children = childrenOfContext.get(task.id);
    if (!children) {
      return rowsOf(task, groupId, depth);
    }
    const toggleId = `${contextGroupId}/${task.id}`;
    const isExpanded = (folded !== 'collapsed') !== toggledIds.has(toggleId);
    return [
      { task, groupId: contextGroupId, toggleId, isContext: true, depth, branch: isExpanded ? 'expanded' : 'collapsed', isLoading: false },
      ...(isExpanded ? children.flatMap((child) => rowsBelowContext(child, depth + 1)) : []),
    ];
  };
  return roots.flatMap((task) => rowsBelowContext(task, 0));
}

function withContext(tasks: Task[], store: Store): { roots: Task[]; childrenOfContext: ReadonlyMap<string, Task[]> } {
  const roots: Task[] = [];
  const childrenOfContext = new Map<string, Task[]>();
  for (const listed of tasks) {
    let task = listed;
    let parent = parentOf(task, store);
    while (parent && !childrenOfContext.has(parent.id)) {
      childrenOfContext.set(parent.id, [task]);
      task = parent;
      parent = parentOf(task, store);
    }
    if (parent) {
      childrenOfContext.get(parent.id)?.push(task);
    } else {
      roots.push(task);
    }
  }
  return { roots, childrenOfContext };
}

function parentOf({ parentId }: Task, store: Store): Task | undefined {
  return parentId === null ? undefined : store.get('task', parentId);
}
