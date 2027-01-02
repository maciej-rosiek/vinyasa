import { GROUPINGS, PERSONAL_DISPLAY, PROJECT_DISPLAY, isGroupable, isPropertyField } from '@vinyasa/lists';
import type { Column, ColumnField, Display, Grouping, ListContext, Ordering } from '@vinyasa/lists';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, EyeOff, Group, Plus, X } from 'lucide-react';
import { memo, useState } from 'react';
import type { CSSProperties, PointerEvent } from 'react';
import { OpenInProviderOnHover } from '../shell/open-in-provider.tsx';
import { IconButton } from '../ui/button.tsx';
import { Menu } from '../ui/menu.tsx';
import type { MenuOption } from '../ui/menu.tsx';
import { startColumnDrag } from './column-drag.ts';
import {
  availableFields,
  clampedTitleWidth,
  clampedWidth,
  columnOf,
  directionLabel,
  movedColumn,
  orderingFor,
  sortedBy,
  sortingBy,
  toggledColumn,
} from './columns.ts';
import { describeField } from './fields.tsx';
import { TaskCell } from './task-cell.tsx';
import { TaskStatus } from './task-parts.tsx';
import { TreeCount, TreeToggle } from './tree-toggle.tsx';
import type { TreePlace } from './tree-toggle.tsx';
import { DropLine, SelectBox, useTaskItem, useTaskRow } from './task-row.tsx';
import type { TaskItemProps } from './task-row.tsx';

export const TABLE_ROW_HEIGHT = 36;
export const TABLE_HEADER_HEIGHT = 32;

export const TITLE_VARIABLE = '--column-title';

const TITLE_CELL =
  'sticky left-0 flex items-center border-r border-line bg-panel group-data-scrolled/grid:shadow-[4px_0_8px_-4px_rgb(0_0_0/0.35)] group-data-scrolled/grid:[clip-path:inset(0_-8px_0_0)]';

const TITLE_STYLE: CSSProperties = {
  flexGrow: `var(${growVariable(TITLE_VARIABLE)}, 1)`,
  flexShrink: 0,
  width: `var(${TITLE_VARIABLE}, 420px)`,
};

export function growVariable(variable: string): string {
  return `${variable}-grow`;
}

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
      <div role="columnheader" className={`${TITLE_CELL} z-10 self-stretch`} style={TITLE_STYLE}>
        <HeaderButton
          label="Issue"
          field="title"
          display={display}
          context={context}
          options={[]}
          className="self-stretch pl-9"
          onDisplay={onDisplay}
        />
        <ColumnResizer
          name="title"
          variable={TITLE_VARIABLE}
          clamp={clampedTitleWidth}
          onResized={(titleWidth) => onDisplay({ titleWidth })}
          onReset={() => onDisplay({ titleWidth: null })}
        />
      </div>
      {columns.map(({ field }, index) => (
        <div
          key={field}
          role="columnheader"
          data-column={index}
          className="relative flex shrink-0 border-r border-line"
          style={{ width: `var(${columnVariable(index)})` }}
          onPointerDown={(event) => startColumnDrag(event, index, (to) => onDisplay({ columns: movedColumn(columns, index, to) }))}
        >
          <HeaderButton
            label={describeField(field, context).label}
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
              onDisplay({
                columns: id === 'hide' ? toggledColumn(columns, field) : movedColumn(columns, index, id === 'left' ? index - 1 : index + 1),
              })
            }
          />
          <ColumnResizer
            name={String(index)}
            variable={columnVariable(index)}
            clamp={clampedWidth}
            onResized={(width) => onDisplay({ columns: columns.with(index, { field, width }) })}
            onReset={() => onDisplay({ columns: columns.with(index, columnOf(field)) })}
          />
        </div>
      ))}
      <div className="sticky right-0 z-10 flex w-10 shrink-0 items-center justify-center bg-panel">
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
            ...describeField(field, context),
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
  className?: string;
  onDisplay(change: Partial<Display>): void;
  onOption?(id: string): void;
}

function HeaderButton({ label, field, display, context, options, className = '', onDisplay, onOption }: HeaderButtonProps) {
  const [anchor, setAnchor] = useState<Element | null>(null);
  const ordering = orderingFor(field);
  const direction = sortedBy(display, ordering);
  const grouping = groupingFor(field, context);
  const sorting: MenuOption[] =
    ordering === null
      ? []
      : [
          { id: 'ascending', icon: <ArrowUp size={14} /> },
          { id: 'descending', icon: <ArrowDown size={14} /> },
        ].map(({ id, icon }) => ({
          id,
          icon,
          label: directionLabel(ordering, id === 'ascending' ? 'ascending' : 'descending', context),
          section: 'Sort',
          checked: direction === id,
        }));
  const unsorted: MenuOption[] = direction === null ? [] : [{ id: 'unsorted', label: 'Clear the sorting', icon: <X size={14} /> }];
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
        className={`flex min-w-0 flex-1 items-center gap-1 px-2 text-left font-medium text-ink-muted hover:bg-active hover:text-ink ${className}`}
      >
        <span className="truncate">{label}</span>
        {direction === 'ascending' && <ArrowUp size={12} className="shrink-0" />}
        {direction === 'descending' && <ArrowDown size={12} className="shrink-0" />}
      </button>
      {anchor && (
        <Menu
          anchor={anchor}
          isPlain
          placeholder={`Column ${label}`}
          options={[
            ...sorting,
            ...unsorted,
            ...grouped.map((option) => ({ ...option, separated: true })),
            ...options.map((option, index) => ({ ...option, separated: index === 0 })),
          ]}
          onChoose={(id) => {
            if (ordering !== null && (id === 'ascending' || id === 'descending')) {
              onDisplay(sortingBy(ordering, id));
            } else if (id === 'unsorted') {
              onDisplay({ orderBy: defaultOrdering(context), isReversed: false });
            } else if (id === 'group' && grouping !== null) {
              onDisplay({ groupBy: display.groupBy === grouping ? 'none' : grouping });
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

function defaultOrdering({ projectId }: ListContext): Ordering {
  return (projectId === null ? PERSONAL_DISPLAY : PROJECT_DISPLAY).orderBy;
}

function ColumnResizer(props: {
  name: string;
  variable: string;
  clamp(width: number): number;
  onResized(width: number): void;
  onReset(): void;
}) {
  const { name, variable, clamp, onResized, onReset } = props;
  function startResizing(event: PointerEvent<HTMLSpanElement>): void {
    const grid = event.currentTarget.closest<HTMLElement>('[role=grid]');
    const width = event.currentTarget.parentElement?.offsetWidth ?? 0;
    if (event.button !== 0 || !grid) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const stop = new AbortController();
    let next = width;
    event.currentTarget.setPointerCapture(event.pointerId);
    window.addEventListener(
      'pointermove',
      ({ clientX }) => {
        next = clamp(width + clientX - startX);
        grid.style.setProperty(variable, `${next}px`);
        grid.style.setProperty(growVariable(variable), '0');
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
      data-column-resizer={name}
      onDoubleClick={onReset}
      onPointerDown={startResizing}
      className="group/handle absolute inset-y-0 -right-1 z-10 flex w-2 cursor-col-resize touch-none justify-center"
    >
      <span className="w-0.5 group-hover/handle:bg-line-strong group-active/handle:bg-accent" />
    </span>
  );
}

export const TableRow = memo(function TableRow({
  columns,
  context,
  hasKeys,
  toggleId,
  depth,
  branch,
  isLoading,
  hasToggles,
  isDimmed,
  onToggle,
  ...item
}: TaskItemProps & TreePlace & Pick<TableSetup, 'columns' | 'context'> & { hasKeys: boolean }) {
  const { task, groupId, projectId } = item;
  const { isHighlighted, isSelected, isDragged, edge } = useTaskItem(task.id, groupId);
  const row = useTaskRow(item);
  const tint = isSelected ? 'var(--selected)' : isHighlighted ? 'var(--hover)' : null;
  const backgroundImage = tint === null ? undefined : `linear-gradient(${tint}, ${tint})`;
  return (
    <div
      {...row}
      style={{ height: TABLE_ROW_HEIGHT, backgroundImage }}
      className={`group relative flex border-b border-line/60 select-none ${isDragged ? 'opacity-40' : isDimmed ? 'opacity-50' : ''}`}
    >
      <DropLine edge={edge} />
      <div className={`${TITLE_CELL} z-10 gap-2 pr-9 pl-2`} style={{ backgroundImage, ...TITLE_STYLE }}>
        <SelectBox id={task.id} isSelected={isSelected} />
        <TreeToggle
          task={task}
          toggleId={toggleId}
          depth={depth}
          branch={branch}
          isLoading={isLoading}
          hasToggles={hasToggles}
          onToggle={onToggle}
        />
        {hasKeys && <span className="min-w-16 shrink-0 text-ink-faint tabular-nums">{task.key}</span>}
        <TaskStatus task={task} projectId={projectId} />
        <span data-title className="min-w-0 truncate font-medium" title={task.title}>
          {task.title}
        </span>
        <TreeCount task={task} toggleId={toggleId} branch={branch} onToggle={onToggle} />
        <OpenInProviderOnHover kind="task" record={task} className="absolute right-1.5" />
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
