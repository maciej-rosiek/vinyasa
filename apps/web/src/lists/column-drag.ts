import type { PointerEvent as ReactPointerEvent } from 'react';
import { swallowClick } from '../ui/swallow-click.ts';

const THRESHOLD_PX = 5;

export function startColumnDrag(event: ReactPointerEvent<HTMLElement>, from: number, onMoved: (to: number) => void): void {
  if (event.button !== 0 || event.pointerType === 'touch') {
    return;
  }
  const header = event.currentTarget;
  const cells = [...(header.parentElement?.querySelectorAll<HTMLElement>('[data-column]') ?? [])];
  const startX = event.clientX;
  const stop = new AbortController();
  const { signal } = stop;
  const line = document.createElement('div');
  line.className = 'pointer-events-none fixed z-50 w-0.5 bg-accent';
  let isDragging = false;
  let slot = from;

  const finish = (isDropped: boolean) => {
    stop.abort();
    line.remove();
    header.style.opacity = '';
    if (!isDragging) {
      return;
    }
    setTimeout(swallowClick());
    const to = slot > from ? slot - 1 : slot;
    if (isDropped && to !== from) {
      onMoved(to);
    }
  };
  window.addEventListener(
    'pointermove',
    ({ clientX }) => {
      if (!isDragging && Math.abs(clientX - startX) < THRESHOLD_PX) {
        return;
      }
      if (!isDragging) {
        isDragging = true;
        header.style.opacity = '0.5';
        document.body.append(line);
      }
      const bounds = cells.map((cell) => cell.getBoundingClientRect());
      const under = bounds.findIndex(({ left, width }) => clientX < left + width / 2);
      slot = under < 0 ? cells.length : under;
      const edge = under < 0 ? bounds.at(-1)?.right : bounds[under]?.left;
      const { top, height } = header.getBoundingClientRect();
      Object.assign(line.style, { left: `${(edge ?? 0) - 1}px`, top: `${top}px`, height: `${height}px` });
    },
    { signal },
  );
  window.addEventListener('pointerup', () => finish(true), { signal });
  window.addEventListener('pointercancel', () => finish(false), { signal });
}
