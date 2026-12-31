import type { Range } from '@vinyasa/lists';
import { useState } from 'react';
import { Button } from '../ui/button.tsx';
import { Popover } from '../ui/popover.tsx';

export function RangeForm(props: {
  anchor: Element | null;
  placement: 'bottom-start' | 'bottom-end';
  title: string;
  type: 'date' | 'number';
  onApply(range: Range): void;
  onClose(): void;
}) {
  const { anchor, placement, title, type, onApply, onClose } = props;
  const [{ from, to }, setRange] = useState<Range>({ from: '', to: '' });
  const isInverted = from !== '' && to !== '' && (type === 'number' ? Number(from) > Number(to) : from > to);
  const field = 'h-7 w-full min-w-0 rounded-md border border-line-strong bg-panel px-2 focus:border-accent';
  return (
    <Popover takesFocus anchor={anchor} placement={placement} onClose={onClose} className="w-72 p-3">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onApply({ from, to });
        }}
      >
        <div className="mb-2 font-medium">{title}</div>
        <div className="flex gap-2">
          <label className="min-w-0 flex-1 text-mini text-ink-muted">
            From
            <input className={field} type={type} step="any" value={from} onChange={(event) => setRange({ from: event.target.value, to })} />
          </label>
          <label className="min-w-0 flex-1 text-mini text-ink-muted">
            To
            <input className={field} type={type} step="any" value={to} onChange={(event) => setRange({ from, to: event.target.value })} />
          </label>
        </div>
        <div className="mt-3 flex items-center justify-between gap-2">
          <span className="text-mini text-ink-faint">{isInverted ? 'From is after to' : 'One of them can stay empty'}</span>
          <Button type="submit" variant="primary" disabled={isInverted || (from === '' && to === '')}>
            Apply
          </Button>
        </div>
      </form>
    </Popover>
  );
}
