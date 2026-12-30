export interface Neighbors {
  beforeId: string | null;
  afterId: string | null;
}

export interface Insertion extends Neighbors {
  id: string;
}

export type Direction = 'top' | 'up' | 'down' | 'bottom';

export interface DropSpot {
  taskId: string;
  edge: 'above' | 'below';
}

export function neighborsAtDrop(ids: readonly string[], moved: readonly string[], { taskId, edge }: DropSpot): Neighbors | null {
  const others = ids.filter((id) => !moved.includes(id));
  return neighborsAt(ids, moved, others.indexOf(taskId) + (edge === 'below' ? 1 : 0));
}

export function neighborsToward(ids: readonly string[], moved: readonly string[], direction: Direction): Neighbors | null {
  const isMoved = (id: string) => moved.includes(id);
  const othersUntil = (end: number) => ids.slice(0, end).filter((id) => !isMoved(id)).length;
  switch (direction) {
    case 'top':
      return neighborsAt(ids, moved, 0);
    case 'up':
      return neighborsAt(ids, moved, Math.max(0, othersUntil(ids.findIndex(isMoved)) - 1));
    case 'down':
      return neighborsAt(ids, moved, othersUntil(ids.findLastIndex(isMoved)) + 1);
    case 'bottom':
      return neighborsAt(ids, moved, ids.length);
  }
}

function neighborsAt(ids: readonly string[], moved: readonly string[], index: number): Neighbors | null {
  const others = ids.filter((id) => !moved.includes(id));
  const place = Math.min(index, others.length);
  const next = [...others.slice(0, place), ...moved, ...others.slice(place)];
  const isSame = next.length === ids.length && next.every((id, position) => id === ids[position]);
  return isSame ? null : { afterId: others[place - 1] ?? null, beforeId: others[place] ?? null };
}

export function insertionsOf(ids: readonly string[], { beforeId, afterId }: Neighbors): Insertion[] {
  const middle = Math.floor(ids.length / 2);
  const id = ids[middle];
  if (id === undefined) {
    return [];
  }
  return [
    { id, beforeId, afterId },
    ...insertionsOf(ids.slice(0, middle), { beforeId: id, afterId }),
    ...insertionsOf(ids.slice(middle + 1), { beforeId, afterId: id }),
  ];
}

export function returnsOf(ids: readonly string[], moved: ReadonlySet<string>): Insertion[] {
  const insertions: Insertion[] = [];
  let run: string[] = [];
  let afterId: string | null = null;
  for (const id of ids) {
    if (moved.has(id)) {
      run.push(id);
      continue;
    }
    insertions.push(...insertionsOf(run, { beforeId: id, afterId }));
    run = [];
    afterId = id;
  }
  return [...insertions, ...insertionsOf(run, { beforeId: null, afterId })];
}
