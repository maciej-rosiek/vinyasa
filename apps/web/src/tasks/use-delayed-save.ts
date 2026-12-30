import { useEffect, useMemo, useRef } from 'react';
import { useLatest } from '../ui/use-latest.ts';

const DELAY_MS = 900;

export function useDelayedSave<T>(save: (value: T) => void): { change(value: T): void; flush(): void } {
  const waiting = useRef<{ value: T; timer: ReturnType<typeof setTimeout> } | null>(null);
  const saveLatest = useLatest(save);
  const controls = useMemo(() => {
    const flush = () => {
      const current = waiting.current;
      if (current) {
        clearTimeout(current.timer);
        waiting.current = null;
        saveLatest(current.value);
      }
    };
    return {
      flush,
      change(value: T) {
        clearTimeout(waiting.current?.timer);
        waiting.current = { value, timer: setTimeout(flush, DELAY_MS) };
      },
    };
  }, [saveLatest]);
  useEffect(() => {
    window.addEventListener('pagehide', controls.flush);
    return () => {
      window.removeEventListener('pagehide', controls.flush);
      controls.flush();
    };
  }, [controls]);
  return controls;
}
