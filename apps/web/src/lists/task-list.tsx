import { defaultRangeExtractor, useVirtualizer } from '@tanstack/react-virtual';
import type { Range } from '@tanstack/react-virtual';
import { ChevronRight, Plus } from 'lucide-react';
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { IconButton } from '../ui/button.tsx';
import { useShared } from '../ui/keyed-state.ts';
import { dropTarget } from './drag.ts';
import type { DragStart } from './drag.ts';
import { GroupMark } from './group-mark.tsx';
import type { TaskGroup } from './grouping.ts';
import { ROW_HEIGHT, TaskRow } from './task-row.tsx';
import { TABLE_HEADER_HEIGHT, TABLE_ROW_HEIGHT, TableHeader, TableRow, columnVariable } from './task-table.tsx';
import type { TableSetup } from './task-table.tsx';
import { useListKeys } from './use-list-keys.ts';

const HEADER_HEIGHT = 36;
const OVERSCAN = 12;

export interface TaskCollectionProps {
  groups: TaskGroup[];
  projectId: string | null;
  hasPriority: boolean;
  hasHeaders: boolean;
  onOpen(taskId: string): void;
  onDrop: DragStart['onDrop'];
  onAdd(group: TaskGroup): void;
}

type Entry = { kind: 'header'; group: TaskGroup } | { kind: 'task'; group: TaskGroup; index: number };

export function TaskList({
  groups,
  projectId,
  hasPriority,
  hasHeaders,
  onOpen,
  onDrop,
  onAdd,
  table = null,
}: TaskCollectionProps & { table?: TableSetup | null }) {
  const rowHeight = table === null ? ROW_HEIGHT : TABLE_ROW_HEIGHT;
  const top = table === null ? 0 : TABLE_HEADER_HEIGHT;
  const scrollRef = useRef<HTMLDivElement>(null);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());

  const { entries, headers, taskIds, entryOfTask } = useMemo(() => {
    const flat: Entry[] = [];
    const headerIndexes: number[] = [];
    const ids: string[] = [];
    const positions = new Map<string, number>();
    for (const group of groups) {
      if (hasHeaders) {
        headerIndexes.push(flat.length);
        flat.push({ kind: 'header', group });
      }
      if (!collapsed.has(group.id)) {
        group.tasks.forEach((task, index) => {
          if (!positions.has(task.id)) {
            positions.set(task.id, flat.length);
            ids.push(task.id);
          }
          flat.push({ kind: 'task', group, index });
        });
      }
    }
    return { entries: flat, headers: headerIndexes, taskIds: ids, entryOfTask: positions };
  }, [groups, collapsed, hasHeaders]);

  const stickyRef = useRef(0);
  const rangeExtractor = useCallback(
    (range: Range) => {
      stickyRef.current = headers.findLast((index) => index <= range.startIndex) ?? -1;
      const indexes = defaultRangeExtractor(range);
      return stickyRef.current < 0 || indexes.includes(stickyRef.current) ? indexes : [stickyRef.current, ...indexes];
    },
    [headers],
  );

  const virtualizer = useVirtualizer({
    count: entries.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => (entries[index]?.kind === 'header' ? HEADER_HEIGHT : rowHeight),
    getItemKey: (index) => {
      const entry = entries[index];
      return entry?.kind === 'task' ? `${entry.group.id}/${entry.group.tasks[entry.index]?.id}` : `header/${entry?.group.id}`;
    },
    scrollMargin: top,
    scrollPaddingStart: top + (hasHeaders ? HEADER_HEIGHT : 0),
    overscan: OVERSCAN,
    rangeExtractor,
  });

  useListKeys(taskIds, {
    onOpen,
    reveal: (id) => {
      const index = entryOfTask.get(id);
      if (index !== undefined) {
        virtualizer.scrollToIndex(index, { align: 'auto' });
      }
    },
  });

  const columns = table?.columns;
  useLayoutEffect(() => {
    columns?.forEach(({ width }, index) => scrollRef.current?.style.setProperty(columnVariable(index), `${width}px`));
  }, [columns]);

  const toggle = (groupId: string) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (!next.delete(groupId)) {
        next.add(groupId);
      }
      return next;
    });

  return (
    <div
      ref={scrollRef}
      data-drag-scroll=""
      data-scroll=""
      className={`h-full overscroll-contain ${table === null ? 'overflow-y-auto' : 'overflow-auto'}`}
      role="grid"
      aria-label="Issues"
    >
      <div className={table === null ? '' : 'w-max min-w-full'}>
        {table && <TableHeader {...table} />}
        <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
          {virtualizer.getVirtualItems().map(({ key, index, start }) => {
            const entry = entries[index];
            if (!entry) {
              return null;
            }
            if (entry.kind === 'header') {
              const isStuck = index === stickyRef.current;
              return (
                <div
                  key={key}
                  className={isStuck ? 'sticky z-20' : 'absolute top-0 left-0 w-full'}
                  style={isStuck ? { top } : { transform: `translateY(${start - top}px)` }}
                >
                  <GroupHeader
                    group={entry.group}
                    isCollapsed={collapsed.has(entry.group.id)}
                    onToggle={() => toggle(entry.group.id)}
                    onAdd={() => onAdd(entry.group)}
                  />
                </div>
              );
            }
            const task = entry.group.tasks[entry.index];
            return task ? (
              <div key={key} className="absolute top-0 left-0 w-full" style={{ transform: `translateY(${start - top}px)` }}>
                {table ? (
                  <TableRow
                    task={task}
                    groupId={entry.group.id}
                    projectId={projectId}
                    columns={table.columns}
                    context={table.context}
                    onOpen={onOpen}
                    onDrop={onDrop}
                  />
                ) : (
                  <TaskRow
                    task={task}
                    groupId={entry.group.id}
                    projectId={projectId}
                    hasPriority={hasPriority}
                    onOpen={onOpen}
                    onDrop={onDrop}
                  />
                )}
              </div>
            ) : null;
          })}
        </div>
      </div>
    </div>
  );
}

function GroupHeader({ group, isCollapsed, onToggle, onAdd }: { group: TaskGroup; isCollapsed: boolean; onToggle(): void; onAdd(): void }) {
  const isTarget = useShared(dropTarget, (target) => target?.groupId === group.id && target.taskId === null);
  return (
    <div
      data-group-id={group.id}
      style={{ height: HEADER_HEIGHT }}
      className={`group flex items-center gap-2 bg-app pr-4 pl-3 dark:bg-[#18181b] ${isTarget ? 'shadow-[inset_0_0_0_1px_var(--accent)]' : ''}`}
    >
      <button type="button" onClick={onToggle} aria-expanded={!isCollapsed} className="flex min-w-0 flex-1 text-left">
        <span className="sticky left-3 flex min-w-0 items-center gap-2">
          <ChevronRight
            size={12}
            className={`shrink-0 text-ink-faint transition-transform duration-100 ${isCollapsed ? '' : 'rotate-90'}`}
          />
          <GroupMark value={group.value} />
          <span className="truncate font-medium">{group.label}</span>
          <span className="text-ink-faint tabular-nums">{group.tasks.length}</span>
        </span>
      </button>
      <IconButton
        label={`New issue in ${group.label}`}
        className="size-6 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
        onClick={onAdd}
      >
        <Plus size={14} />
      </IconButton>
    </div>
  );
}
