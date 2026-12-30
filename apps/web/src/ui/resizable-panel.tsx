import { useLayoutEffect, useRef } from 'react';
import type { KeyboardEvent, PointerEvent, ReactNode } from 'react';
import { SharedValue, useSharedValue } from './keyed-state.ts';
import { readStored, writeStored } from './storage.ts';

const KEY_STEP_PX = 16;

export interface PanelSize {
  width: SharedValue<number>;
  initial: number;
  min: number;
  max: number;
  save(): void;
}

export function panelSize(name: string, { initial, min, max }: { initial: number; min: number; max: number }): PanelSize {
  const key = `width.${name}`;
  const stored = Number(readStored(key) ?? initial);
  const width = new SharedValue(Number.isFinite(stored) ? Math.min(max, Math.max(min, stored)) : initial);
  return { width, initial, min, max, save: () => writeStored(key, String(width.value)) };
}

export interface ResizablePanelProps {
  size: PanelSize;
  edge: 'left' | 'right';
  label: string;
  className: string;
  children: ReactNode;
}

export function ResizablePanel({ size, edge, label, className, children }: ResizablePanelProps) {
  const width = useSharedValue(size.width);
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    panel.current?.style.setProperty('--panel-width', `${width}px`);
  }, [width]);

  const direction = edge === 'right' ? 1 : -1;
  const resize = (next: number) => size.width.set(Math.round(Math.min(size.max, Math.max(size.min, next))));
  const resizeAndSave = (next: number) => {
    resize(next);
    size.save();
  };

  function startResizing(event: PointerEvent<HTMLDivElement>): void {
    if (event.button !== 0 || !panel.current) {
      return;
    }
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = panel.current.offsetWidth;
    const stop = new AbortController();
    const finish = () => {
      stop.abort();
      size.save();
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    window.addEventListener('pointermove', ({ clientX }) => resize(startWidth + (clientX - startX) * direction), { signal: stop.signal });
    window.addEventListener('lostpointercapture', finish, { signal: stop.signal });
  }

  function onKeyDown(event: KeyboardEvent): void {
    const step = event.key === 'ArrowRight' ? KEY_STEP_PX : event.key === 'ArrowLeft' ? -KEY_STEP_PX : 0;
    if (step !== 0) {
      event.preventDefault();
      resizeAndSave(width + step * direction);
    }
  }

  return (
    <div ref={panel} className={className}>
      {children}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={label}
        aria-valuenow={width}
        aria-valuemin={size.min}
        aria-valuemax={size.max}
        tabIndex={0}
        title="Drag to resize, double-click to reset"
        onPointerDown={startResizing}
        onDoubleClick={() => resizeAndSave(size.initial)}
        onKeyDown={onKeyDown}
        className={`group/handle absolute inset-y-0 z-30 flex w-2 cursor-col-resize touch-none justify-center outline-none max-md:hidden ${edge === 'right' ? '-right-1' : '-left-1'}`}
      >
        <span className="w-0.5 transition-colors group-hover/handle:bg-line-strong group-focus-visible/handle:bg-accent group-active/handle:bg-accent" />
      </div>
    </div>
  );
}
