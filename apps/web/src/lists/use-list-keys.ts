import { useEffect } from 'react';
import { useShortcuts } from '../ui/shortcuts.ts';
import { clearSelection, highlighted, hoveredGroupId, selection, steppedToTask, toggleSelected, visibleTaskIds } from '../tasks/targets.ts';

interface ListKeys {
  placeOfContext?: ReadonlyMap<string, number>;
  onOpen(id: string): void;
  reveal(id: string): void;
}

export function useListKeys(taskIds: readonly string[], { placeOfContext, onOpen, reveal }: ListKeys): void {
  useEffect(() => {
    visibleTaskIds.set(taskIds);
  }, [taskIds]);

  useEffect(() => {
    if (steppedToTask.value !== null && taskIds.includes(steppedToTask.value)) {
      reveal(steppedToTask.value);
    } else if (highlighted.value !== null && !taskIds.includes(highlighted.value)) {
      highlighted.set(null);
    }
    steppedToTask.set(null);
    return clearSelection;
  }, []);

  function move(step: number, isExtending: boolean): void {
    const current = highlighted.value === null ? -1 : taskIds.indexOf(highlighted.value);
    const place = placeOfContext?.get(`${hoveredGroupId.value}/${highlighted.value}`);
    const target = place === undefined ? (current < 0 ? 0 : current + step) : step > 0 ? place : place - 1;
    const next = taskIds[Math.min(taskIds.length - 1, Math.max(0, target))];
    if (next === undefined) {
      return;
    }
    if (isExtending) {
      const ids = [highlighted.value, next].filter((id) => id !== null);
      selection.set(new Set([...selection.value, ...ids]));
    }
    highlighted.set(next);
    hoveredGroupId.set(null);
    reveal(next);
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }

  const onHighlighted = (act: (id: string) => void) => () => {
    if (highlighted.value !== null) {
      act(highlighted.value);
    }
  };

  useShortcuts({
    arrowdown: () => move(1, false),
    arrowup: () => move(-1, false),
    j: () => move(1, false),
    k: () => move(-1, false),
    'shift+arrowdown': () => move(1, true),
    'shift+arrowup': () => move(-1, true),
    'shift+j': () => move(1, true),
    'shift+k': () => move(-1, true),
    x: onHighlighted(toggleSelected),
    enter: onHighlighted(onOpen),
    'mod+a': () => selection.set(new Set(taskIds)),
    ...(taskIds.length > 0 ? { escape: clearSelection } : {}),
  });
}
