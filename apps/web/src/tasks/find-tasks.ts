import { isClosed } from '@vinyasa/core';
import type { Task } from '@vinyasa/core';
import type { Store } from '../replica/index.ts';
import { matches } from '../ui/menu.tsx';

export function findTasks(store: Store, query: string, limit: number): Task[] {
  const wanted = query.trim().toLowerCase();
  if (wanted === '') {
    return [];
  }
  return store
    .all('task')
    .filter((task) => matches(`${task.key ?? ''} ${task.title}`, wanted))
    .map((task) => ({ task, score: scoreOf(task, wanted) }))
    .toSorted((left, right) => right.score - left.score || (left.task.updatedAt < right.task.updatedAt ? 1 : -1))
    .slice(0, limit)
    .map(({ task }) => task);
}

function scoreOf(task: Task, wanted: string): number {
  const title = task.title.toLowerCase();
  const isExactKey = task.key?.toLowerCase() === wanted;
  return (isExactKey ? 8 : 0) + (title.startsWith(wanted) ? 4 : title.includes(wanted) ? 2 : 0) + (isClosed(task.statusKind) ? 0 : 1);
}
