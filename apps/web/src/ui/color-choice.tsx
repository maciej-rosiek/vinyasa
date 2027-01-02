import { PROJECT_COLORS } from '@vinyasa/core';
import { useState } from 'react';
import { Popover } from './popover.tsx';

export function ColorChoice({ label, value, onChange }: { label: string; value: string; onChange(color: string): void }) {
  const [anchor, setAnchor] = useState<Element | null>(null);
  return (
    <>
      <button
        type="button"
        aria-label={label}
        title={label}
        data-popover={anchor ? '' : undefined}
        onClick={(event) => setAnchor(anchor ? null : event.currentTarget)}
        className="flex size-8 shrink-0 items-center justify-center rounded-md hover:bg-active"
      >
        <span className="size-4 rounded-full" style={{ background: value }} />
      </button>
      {anchor && (
        <Popover anchor={anchor} onClose={() => setAnchor(null)} className="p-2">
          <div role="listbox" aria-label={label} className="grid grid-cols-5 gap-1">
            {PROJECT_COLORS.map((color) => (
              <button
                key={color}
                type="button"
                role="option"
                aria-selected={color === value}
                aria-label={color}
                onClick={() => {
                  onChange(color);
                  setAnchor(null);
                }}
                className="flex size-7 items-center justify-center rounded-md hover:bg-active aria-selected:bg-active"
              >
                <span className="size-4 rounded-full" style={{ background: color }} />
              </button>
            ))}
          </div>
        </Popover>
      )}
    </>
  );
}
