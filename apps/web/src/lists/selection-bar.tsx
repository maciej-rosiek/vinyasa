import { commonStatusLabel, keyPropertiesOf } from '@vinyasa/lists';
import { ArrowDownToLine, ArrowUpToLine, CircleDashed, CircleDot, Command, SignalHigh, Tag, UserRound, X } from 'lucide-react';
import type { MouseEvent } from 'react';
import { useStore } from '../replica/index.ts';
import { openPicker } from '../pickers/picker-state.ts';
import type { PickerKind } from '../pickers/picker-state.ts';
import { arrangement, clearSelection, selectedIds, selection } from '../tasks/targets.ts';
import { Button, IconButton } from '../ui/button.tsx';
import { useSharedValue } from '../ui/keyed-state.ts';

export function SelectionBar() {
  const store = useStore();
  const selected = useSharedValue(selection);
  const arranged = useSharedValue(arrangement);
  if (selected.size === 0) {
    return null;
  }
  const tasks = [...selected].flatMap((id) => store.get('task', id) ?? []);
  const open = (kind: PickerKind) => (event: MouseEvent<HTMLButtonElement>) =>
    openPicker({ kind, taskIds: selectedIds(), anchor: event.currentTarget });
  return (
    <div
      className="appear absolute bottom-5 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1 rounded-xl bg-raised p-1.5 shadow-popover"
      role="toolbar"
      aria-label="Selected issues"
    >
      <span className="px-2 font-medium whitespace-nowrap tabular-nums">{selected.size} selected</span>
      {keyPropertiesOf(store, tasks).map(({ id, name }) => (
        <Button
          key={id}
          variant="ghost"
          onClick={({ currentTarget }) => openPicker({ kind: 'property', taskIds: selectedIds(), anchor: currentTarget, propertyId: id })}
        >
          <CircleDot size={14} /> {name}
        </Button>
      ))}
      <Button variant="ghost" onClick={open('status')}>
        <CircleDashed size={14} /> {commonStatusLabel(store, tasks)}
      </Button>
      <Button variant="ghost" onClick={open('assignee')}>
        <UserRound size={14} /> Assignee
      </Button>
      <Button variant="ghost" onClick={open('priority')}>
        <SignalHigh size={14} /> Priority
      </Button>
      <Button variant="ghost" onClick={open('labels')}>
        <Tag size={14} /> Labels
      </Button>
      {arranged && (
        <>
          <IconButton label="Move to top" onClick={() => arranged.move(selectedIds(), 'top')}>
            <ArrowUpToLine size={14} />
          </IconButton>
          <IconButton label="Move to bottom" onClick={() => arranged.move(selectedIds(), 'bottom')}>
            <ArrowDownToLine size={14} />
          </IconButton>
        </>
      )}
      <Button onClick={open('actions')}>
        <Command size={13} /> Actions
      </Button>
      <IconButton label="Clear selection" onClick={clearSelection}>
        <X size={14} />
      </IconButton>
    </div>
  );
}
