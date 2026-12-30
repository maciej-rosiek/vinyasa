import { useEffect } from 'react';
import { useShortcuts } from '../ui/shortcuts.ts';
import { useLatest } from '../ui/use-latest.ts';
import type { Direction } from './arranging.ts';
import { arrangement, targetIds } from './targets.ts';

export function useArrangement(taskIds: readonly string[] | null, onMove: (ids: string[], direction: Direction) => void): void {
  const move = useLatest(onMove);
  useEffect(() => {
    arrangement.set(taskIds && { taskIds, move });
    return () => arrangement.set(null);
  }, [taskIds, move]);

  const moveTargets = (direction: Direction) => () => {
    const ids = targetIds().filter((id) => taskIds?.includes(id));
    if (ids.length > 0) {
      onMove(ids, direction);
    }
  };
  useShortcuts(
    taskIds === null
      ? {}
      : {
          'alt+arrowup': moveTargets('up'),
          'alt+arrowdown': moveTargets('down'),
          'alt+shift+arrowup': moveTargets('top'),
          'alt+shift+arrowdown': moveTargets('bottom'),
        },
  );
}
