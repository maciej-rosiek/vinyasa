import type { Task } from '@vinyasa/core';
import { MAX_DEPTH } from '@vinyasa/lists';
import { useEffect, useState } from 'react';
import { useReplica } from '../replica/index.ts';
import type { Store } from '../replica/index.ts';
import { useLatest } from '../ui/use-latest.ts';

const PARENTS_PER_REQUEST = 20;

const requestedIds = new Set<string>();

export function useSubIssues(tasks: Task[], isWanted: boolean): { isLoading: boolean } {
  const replica = useReplica();
  const [isLoading, setLoading] = useState(false);
  const nextParents = useLatest(() => parentsWithoutChildren(tasks, replica.store).slice(0, PARENTS_PER_REQUEST));
  useEffect(() => {
    if (!isWanted) {
      return;
    }
    let isStopped = false;
    async function load(): Promise<void> {
      for (let ids = nextParents(); ids.length > 0 && !isStopped; ids = nextParents()) {
        setLoading(true);
        ids.forEach((id) => requestedIds.add(id));
        try {
          await replica.loadSubIssues(ids);
        } catch {
          ids.forEach((id) => requestedIds.delete(id));
          return;
        }
      }
    }
    void load().finally(() => setLoading(false));
    return () => {
      isStopped = true;
    };
  }, [replica, isWanted, nextParents]);
  return { isLoading };
}

function parentsWithoutChildren(tasks: Task[], store: Store): string[] {
  const missing = new Set<string>();
  const visit = (task: Task, depth: number): void => {
    if (task.childCount === 0 || depth === MAX_DEPTH) {
      return;
    }
    const children = store.childrenOf(task.id);
    if (children.length < task.childCount && !requestedIds.has(task.id) && !task.id.startsWith('new-')) {
      missing.add(task.id);
    }
    children.forEach((child) => visit(child, depth + 1));
  };
  tasks.forEach((task) => visit(task, 0));
  return [...missing];
}
