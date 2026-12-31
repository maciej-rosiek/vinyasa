import type { Display, SearchMatches, TaskGroup } from '@vinyasa/lists';
import { defaultRangeExtractor, useVirtualizer } from '@tanstack/react-virtual';
import type { Range } from '@tanstack/react-virtual';
import { ChevronRight, Plus } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { IconButton } from '../ui/button.tsx';
import { useQuery } from '../replica/index.ts';
import { highlighted } from '../tasks/targets.ts';
import { useShared, useSharedValue } from '../ui/keyed-state.ts';
import { usePageKey, useScrollMemory } from '../ui/scroll-memory.ts';
import { useShortcuts } from '../ui/shortcuts.ts';
import { dropTarget } from './drag.ts';
import type { DragStart } from './drag.ts';
import { changeFolding, shownTrees, toggledIn, useFolding } from './folding.ts';
import { GroupMark } from './group-mark.tsx';
import type { ShownFields } from './shown-fields.ts';
import { ROW_HEIGHT, TaskRow } from './task-row.tsx';
import {
  TABLE_HEADER_HEIGHT,
  TABLE_ROW_HEIGHT,
  TITLE_VARIABLE,
  TableHeader,
  TableRow,
  columnVariable,
  growVariable,
} from './task-table.tsx';
import type { TableSetup } from './task-table.tsx';
import { hasTrees, loadedTrees, toggleFoundTree, toggleTree, toggledFoundTrees, toggledTrees, treeRows } from './trees.ts';
import type { TreeRow } from './trees.ts';
import { useListKeys } from './use-list-keys.ts';

const HEADER_HEIGHT = 36;
const OVERSCAN = 12;

export interface TaskCollectionProps {
  groups: TaskGroup[];
  display: Display;
  projectId: string | null;
  fields: ShownFields;
  hasHeaders: boolean;
  found: SearchMatches | null;
  onOpen(taskId: string): void;
  onDrop: DragStart['onDrop'];
  onAdd(group: TaskGroup): void;
}

type Entry = { kind: 'header'; group: TaskGroup; isSub: boolean } | { kind: 'task'; row: TreeRow; isDimmed: boolean };

export function TaskList({
  groups,
  display,
  projectId,
  fields,
  hasHeaders,
  found,
  onOpen,
  onDrop,
  onAdd,
  table = null,
}: TaskCollectionProps & { table?: TableSetup | null }) {
  const rowHeight = table === null ? ROW_HEIGHT : TABLE_ROW_HEIGHT;
  const top = table === null ? 0 : TABLE_HEADER_HEIGHT;
  const scrollRef = useRef<HTMLDivElement>(null);
  const pageKey = usePageKey();
  const folding = useFolding(pageKey);
  const collapsed = useMemo(() => new Set(folding.closedGroups), [folding.closedGroups]);
  const folded = found === null ? folding.trees : null;

  const toggledOutside = useSharedValue(found === null ? toggledTrees : toggledFoundTrees);
  const toggled = useMemo(
    () => (folded === null ? toggledOutside : new Set(folding.toggledTrees)),
    [folded, toggledOutside, folding.toggledTrees],
  );
  const toggleFolded = useCallback(
    (toggleId: string) => changeFolding(pageKey, ({ toggledTrees: ids }) => ({ toggledTrees: toggledIn(ids, toggleId) })),
    [pageKey],
  );
  const onToggle = found !== null ? toggleFoundTree : folded === null ? toggleTree : toggleFolded;
  const loaded = useSharedValue(loadedTrees);
  const hasToggles = useMemo(() => hasTrees(display, groups), [display, groups]);

  const { entries, headers, subheaders, taskIds, entryOfTask, placeOfContext } = useQuery(
    ['task'],
    (store) => {
      const flat: Entry[] = [];
      const headerIndexes: number[] = [];
      const subheaderIndexes: number[] = [];
      const ids: string[] = [];
      const positions = new Map<string, number>();
      const places = new Map<string, number>();
      const matchingIds = new Set(groups.flatMap(({ tasks }) => tasks.map(({ id }) => id)));
      const isFiltered = display.filters.rules.length > 0;
      const addTasks = (group: TaskGroup) =>
        treeRows(group, store, display, { toggled, loaded, found, folded }).forEach((row) => {
          if (row.isContext) {
            places.set(`${row.groupId}/${row.task.id}`, ids.length);
          } else if (!positions.has(row.task.id)) {
            positions.set(row.task.id, flat.length);
            ids.push(row.task.id);
          }
          flat.push({
            kind: 'task',
            row,
            isDimmed: row.isContext || (found === null ? isFiltered && !matchingIds.has(row.task.id) : !found.matchedIds.has(row.task.id)),
          });
        });
      for (const group of groups) {
        if (hasHeaders) {
          headerIndexes.push(flat.length);
          flat.push({ kind: 'header', group, isSub: false });
        }
        if (collapsed.has(group.id)) {
          continue;
        }
        if (group.subgroups.length === 0) {
          addTasks(group);
        }
        for (const subgroup of group.subgroups) {
          subheaderIndexes.push(flat.length);
          flat.push({ kind: 'header', group: subgroup, isSub: true });
          if (!collapsed.has(subgroup.id)) {
            addTasks(subgroup);
          }
        }
      }
      return {
        entries: flat,
        headers: headerIndexes,
        subheaders: subheaderIndexes,
        taskIds: ids,
        entryOfTask: positions,
        placeOfContext: places,
      };
    },
    [groups, collapsed, hasHeaders, display, toggled, loaded, found, folded],
  );

  useEffect(() => {
    const branches = new Set(entries.map((entry) => (entry.kind === 'task' ? entry.row.branch : null)));
    shownTrees.set({ hasExpanded: branches.has('expanded'), hasCollapsed: branches.has('collapsed') });
  }, [entries]);

  const place = useScrollMemory(scrollRef, `${pageKey}/${display.layout}`, (rows) => {
    const tops = new Map<string, number>();
    let end = top;
    for (const entry of entries) {
      if (entry.kind === 'task') {
        tops.set(`${entry.row.groupId}/${entry.row.task.id}`, end);
      }
      end += entry.kind === 'header' ? HEADER_HEIGHT : rowHeight;
    }
    return rows
      .filter(({ taskId }) => taskId !== highlighted.value)
      .flatMap(({ groupId, taskId, y }) => {
        const rowTop = tops.get(`${groupId}/${taskId}`);
        return rowTop === undefined ? [] : [Math.max(0, rowTop - y)];
      })
      .at(0);
  });

  const stickyRef = useRef<{ header: number; subheader: number }>({ header: -1, subheader: -1 });
  const rangeExtractor = useCallback(
    (range: Range) => {
      const header = headers.findLast((index) => index <= range.startIndex) ?? -1;
      const subheader = subheaders.findLast((index) => index > header && index <= range.startIndex + 1) ?? -1;
      stickyRef.current = { header, subheader };
      const stuck = [header, subheader].filter((index) => index >= 0);
      return [...stuck, ...defaultRangeExtractor(range).filter((index) => !stuck.includes(index))];
    },
    [headers, subheaders],
  );

  const virtualizer = useVirtualizer({
    count: entries.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => (entries[index]?.kind === 'header' ? HEADER_HEIGHT : rowHeight),
    getItemKey: (index) => {
      const entry = entries[index];
      return entry?.kind === 'task' ? `${entry.row.groupId}/${entry.row.task.id}` : `header/${entry?.group.id}`;
    },
    scrollMargin: top,
    scrollPaddingStart: top + (hasHeaders ? HEADER_HEIGHT : 0) + (subheaders.length > 0 ? HEADER_HEIGHT : 0),
    overscan: OVERSCAN,
    initialOffset: place.top,
    rangeExtractor,
  });

  const reveal = (id: string) => {
    const index = entryOfTask.get(id);
    if (index !== undefined) {
      virtualizer.scrollToIndex(index, { align: 'auto' });
    }
  };
  useListKeys(taskIds, { onOpen, reveal, placeOfContext });

  const highlightedRow = () => {
    const entry = highlighted.value === null ? undefined : entries[entryOfTask.get(highlighted.value) ?? -1];
    return entry?.kind === 'task' ? entry.row : null;
  };
  useShortcuts({
    arrowright: () => {
      const row = highlightedRow();
      if (row?.branch === 'collapsed') {
        onToggle(row.toggleId);
      }
    },
    arrowleft: () => {
      const row = highlightedRow();
      if (row?.branch === 'expanded') {
        onToggle(row.toggleId);
      } else if (row && row.depth > 0 && row.task.parentId !== null && entryOfTask.has(row.task.parentId)) {
        highlighted.set(row.task.parentId);
        reveal(row.task.parentId);
      }
    },
  });

  const columns = table?.columns;
  const titleWidth = table?.display.titleWidth ?? null;
  useLayoutEffect(() => {
    columns?.forEach(({ width }, index) => scrollRef.current?.style.setProperty(columnVariable(index), `${width}px`));
    if (titleWidth === null) {
      scrollRef.current?.style.removeProperty(TITLE_VARIABLE);
      scrollRef.current?.style.removeProperty(growVariable(TITLE_VARIABLE));
    } else {
      scrollRef.current?.style.setProperty(TITLE_VARIABLE, `${titleWidth}px`);
      scrollRef.current?.style.setProperty(growVariable(TITLE_VARIABLE), '0');
    }
  }, [columns, titleWidth]);

  const toggle = (groupId: string) => changeFolding(pageKey, ({ closedGroups }) => ({ closedGroups: toggledIn(closedGroups, groupId) }));

  return (
    <div
      ref={scrollRef}
      data-drag-scroll=""
      data-scroll=""
      className={`group/grid h-full overscroll-contain ${table === null ? 'overflow-y-auto' : 'overflow-auto'}`}
      role="grid"
      aria-label="Issues"
      onScroll={(event) => event.currentTarget.toggleAttribute('data-scrolled', event.currentTarget.scrollLeft > 0)}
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
              const isStuck = index === stickyRef.current.header || index === stickyRef.current.subheader;
              return (
                <div
                  key={key}
                  className={isStuck ? `sticky ${entry.isSub ? 'z-10' : 'z-20'}` : 'absolute top-0 left-0 w-full'}
                  style={isStuck ? { top: entry.isSub ? top + HEADER_HEIGHT : top } : { transform: `translateY(${start - top}px)` }}
                >
                  <GroupHeader
                    group={entry.group}
                    isSub={entry.isSub}
                    isCollapsed={collapsed.has(entry.group.id)}
                    onToggle={() => toggle(entry.group.id)}
                    onAdd={() => onAdd(entry.group)}
                  />
                </div>
              );
            }
            const { task, groupId, toggleId, depth, branch, isLoading } = entry.row;
            const shared = {
              task,
              groupId,
              toggleId,
              depth,
              branch,
              isLoading,
              hasToggles,
              isDimmed: entry.isDimmed,
              onToggle,
              onOpen,
              onDrop,
            };
            const ownProjectId = task.placements.some((placement) => placement.projectId === projectId) ? projectId : null;
            return (
              <div key={key} className="absolute top-0 left-0 w-full" style={{ transform: `translateY(${start - top}px)` }}>
                {table ? (
                  <TableRow {...shared} projectId={ownProjectId} columns={table.columns} context={table.context} hasKeys={fields.hasKeys} />
                ) : (
                  <TaskRow {...shared} projectId={ownProjectId} fields={fields} />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function GroupHeader(props: { group: TaskGroup; isSub: boolean; isCollapsed: boolean; onToggle(): void; onAdd(): void }) {
  const { group, isSub, isCollapsed, onToggle, onAdd } = props;
  const isTarget = useShared(dropTarget, (target) => target?.groupId === group.id && target.taskId === null);
  return (
    <div
      data-group-id={group.id}
      style={{ height: HEADER_HEIGHT }}
      className={`group flex items-center gap-2 pr-4 ${isSub ? 'border-b border-line/60 bg-panel pl-8' : 'bg-app pl-3 dark:bg-[#18181b]'} ${isTarget ? 'shadow-[inset_0_0_0_1px_var(--accent)]' : ''}`}
    >
      <button type="button" onClick={onToggle} aria-expanded={!isCollapsed} className="flex min-w-0 flex-1 text-left">
        <span className={`sticky flex min-w-0 items-center gap-2 ${isSub ? 'left-8' : 'left-3'}`}>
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
