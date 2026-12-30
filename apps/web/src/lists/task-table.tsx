import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, EyeOff, Group, Plus } from 'lucide-react';
import { memo, useState } from 'react';
import type { PointerEvent } from 'react';
import { OpenInProviderOnHover } from '../shell/open-in-provider.tsx';
import { IconButton } from '../ui/button.tsx';
import { Menu } from '../ui/menu.tsx';
import type { MenuOption } from '../ui/menu.tsx';
import { availableFields, clampedWidth, movedColumn, orderingFor, sortedBy, sortingBy, toggledColumn } from './columns.ts';
import { GROUPINGS } from './display.ts';
import type { Column, ColumnField, Display, Grouping } from './display.ts';
import { describeField } from './fields.tsx';
import { isGroupable, isPropertyField } from './properties.ts';
import type { ListContext } from './properties.ts';
import { TaskCell } from './task-cell.tsx';
import { TaskStatus } from './task-parts.tsx';
import { DropLine, SelectBox, SubtaskCount, useTaskItem, useTaskRow } from './task-row.tsx';
import type { TaskItemProps } from './task-row.tsx';

export const TABLE_ROW_HEIGHT = 36;
export const TABLE_HEADER_HEIGHT = 32;

const TITLE_CELL = 'sticky left-0 flex min-w-80 flex-1 items-center border-r border-line bg-panel';

export interface TableSetup {
  columns: Column[];
  display: Display;
  context: ListContext;
  onDisplay(change: Partial<Display>): void;
}

export function columnVariable(index: number): string {
  return `--column-${index}`;
}

export function TableHeader({ columns, display, context, onDisplay }: TableSetup) {
  const [adding, setAdding] = useState<Element | null>(null);
  const fields = availableFields(context);
  return (
    <div role="row" style={{ height: TABLE_HEADER_HEIGHT }} className="sticky top-0 z-30 flex border-b border-line bg-panel text-mini">
      <div className={`${TITLE_CELL} z-10 pl-8`}>
        <HeaderButton label="Issue" field="title" display={display} context={context} options={[]} onDisplay={onDisplay} />
      </div>
      {columns.map(({ field, width }, index) => (
        <div key={field} className="relative flex shrink-0 border-r border-line" style={{ width: `var(${columnVariable(index)})` }}>
          <HeaderButton
            label={describeField(field, context.properties).label}
            field={field}
            display={display}
            context={context}
            onDisplay={onDisplay}
            options={[
              { id: 'left', label: 'Move left', icon: <ArrowLeft size={14} />, isPossible: index > 0 },
              { id: 'right', label: 'Move right', icon: <ArrowRight size={14} />, isPossible: index < columns.length - 1 },
              { id: 'hide', label: 'Hide column', icon: <EyeOff size={14} />, isPossible: true },
            ].filter(({ isPossible }) => isPossible)}
            onOption={(id) =>
              onDisplay({ columns: id === 'hide' ? toggledColumn(columns, field) : movedColumn(columns, index, id === 'left' ? -1 : 1) })
            }
          />
          <ColumnResizer
            index={index}
            width={width}
            onResized={(next) => onDisplay({ columns: columns.with(index, { field, width: next }) })}
          />
        </div>
      ))}
      <div className="flex w-10 shrink-0 items-center justify-center">
        <IconButton label="Add or remove columns" className="size-6" onClick={(event) => setAdding(event.currentTarget)}>
          <Plus size={14} />
        </IconButton>
      </div>
      {adding && (
        <Menu
          isMultiple
          anchor={adding}
          placement="bottom-end"
          placeholder="Show columns..."
          options={fields.map((field) => ({
            id: field,
            ...describeField(field, context.properties),
            section: isPropertyField(field) ? 'Fields' : 'Issue',
            checked: columns.some((column) => column.field === field),
          }))}
          onChoose={(id) => {
            const field = fields.find((candidate) => candidate === id);
            if (field) {
              onDisplay({ columns: toggledColumn(columns, field) });
            }
          }}
          onClose={() => setAdding(null)}
        />
      )}
    </div>
  );
}

interface HeaderButtonProps {
  label: string;
  field: ColumnField | 'title';
  display: Display;
  context: ListContext;
  options: MenuOption[];
  onDisplay(change: Partial<Display>): void;
  onOption?(id: string): void;
}

function HeaderButton({ label, field, display, context, options, onDisplay, onOption }: HeaderButtonProps) {
  const [anchor, setAnchor] = useState<Element | null>(null);
  const ordering = orderingFor(field);
  const direction = sortedBy(display, ordering);
  const grouping = groupingFor(field, context);
  const sorting: MenuOption[] =
    ordering === null
      ? []
      : [
          { id: 'ascending', label: 'Sort ascending', icon: <ArrowUp size={14} />, checked: direction === 'ascending' },
          { id: 'descending', label: 'Sort descending', icon: <ArrowDown size={14} />, checked: direction === 'descending' },
        ];
  const grouped: MenuOption[] =
    grouping === null
      ? []
      : [{ id: 'group', label: `Group by ${label}`, icon: <Group size={14} />, checked: display.groupBy === grouping }];
  return (
    <>
      <button
        type="button"
        aria-label={`Column ${label}`}
        title={label}
        onClick={(event) => setAnchor(event.currentTarget)}
        className="flex min-w-0 flex-1 items-center gap-1 px-2 text-left font-medium text-ink-muted hover:bg-active hover:text-ink"
      >
        <span className="truncate">{label}</span>
        {direction === 'ascending' && <ArrowUp size={12} className="shrink-0" />}
        {direction === 'descending' && <ArrowDown size={12} className="shrink-0" />}
      </button>
      {anchor && (
        <Menu
          anchor={anchor}
          placeholder={`${label}...`}
          options={[...sorting, ...grouped, ...options.map((option, index) => ({ ...option, separated: index === 0 }))]}
          onChoose={(id) => {
            if (ordering !== null && (id === 'ascending' || id === 'descending')) {
              onDisplay(sortingBy(ordering, id));
            } else if (id === 'group' && grouping !== null) {
              onDisplay({ groupBy: grouping });
            } else {
              onOption?.(id);
            }
          }}
          onClose={() => setAnchor(null)}
        />
      )}
    </>
  );
}

function groupingFor(field: ColumnField | 'title', { projectId, properties }: ListContext): Grouping | null {
  if (isPropertyField(field)) {
    const property = properties.get(field);
    return property && isGroupable(property) ? field : null;
  }
  return field === 'project' && projectId !== null ? null : (GROUPINGS.find((candidate) => candidate === field) ?? null);
}

function ColumnResizer({ index, width, onResized }: { index: number; width: number; onResized(width: number): void }) {
  function startResizing(event: PointerEvent<HTMLSpanElement>): void {
    const grid = event.currentTarget.closest<HTMLElement>('[role=grid]');
    if (event.button !== 0 || !grid) {
      return;
    }
    event.preventDefault();
    const startX = event.clientX;
    const stop = new AbortController();
    let next = width;
    event.currentTarget.setPointerCapture(event.pointerId);
    window.addEventListener(
      'pointermove',
      ({ clientX }) => {
        next = clampedWidth(width + clientX - startX);
        grid.style.setProperty(columnVariable(index), `${next}px`);
      },
      { signal: stop.signal },
    );
    window.addEventListener(
      'lostpointercapture',
      () => {
        stop.abort();
        if (next !== width) {
          onResized(next);
        }
      },
      { signal: stop.signal },
    );
  }
  return (
    <span
      data-column-resizer={index}
      onPointerDown={startResizing}
      className="group/handle absolute inset-y-0 -right-1 z-10 flex w-2 cursor-col-resize touch-none justify-center"
    >
      <span className="w-0.5 group-hover/handle:bg-line-strong group-active/handle:bg-accent" />
    </span>
  );
}

export const TableRow = memo(function TableRow({ columns, context, ...item }: TaskItemProps & Pick<TableSetup, 'columns' | 'context'>) {
  const { task, groupId, projectId } = item;
  const { isHighlighted, isSelected, isDragged, edge } = useTaskItem(task.id, groupId);
  const row = useTaskRow(item);
  const tint = isSelected ? 'var(--selected)' : isHighlighted ? 'var(--hover)' : null;
  const backgroundImage = tint === null ? undefined : `linear-gradient(${tint}, ${tint})`;
  return (
    <div
      {...row}
      style={{ height: TABLE_ROW_HEIGHT, backgroundImage }}
      className={`group relative flex border-b border-line/60 select-none ${isDragged ? 'opacity-40' : ''}`}
    >
      <DropLine edge={edge} />
      <div className={`${TITLE_CELL} z-10 gap-2 pr-9 pl-2`} style={{ backgroundImage }}>
        <SelectBox id={task.id} isSelected={isSelected} />
        <TaskStatus task={task} projectId={projectId} />
        <span data-title className="min-w-0 truncate font-medium" title={task.title}>
          {task.title}
        </span>
        {task.childCount > 0 && <SubtaskCount count={task.childCount} />}
        <OpenInProviderOnHover url={task.url} className="absolute right-1.5" />
      </div>
      {columns.map(({ field }, index) => (
        <div
          key={field}
          role="gridcell"
          className="flex shrink-0 items-center overflow-hidden border-r border-line/60"
          style={{ width: `var(${columnVariable(index)})` }}
        >
          <TaskCell task={task} field={field} projectId={projectId} properties={context.properties} />
        </div>
      ))}
      <span className="w-10 shrink-0" />
    </div>
  );
});
