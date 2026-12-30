import { useVirtualizer } from '@tanstack/react-virtual';
import type { VirtualItem } from '@tanstack/react-virtual';
import type { Task } from '@vinyasa/core';
import { Plus } from 'lucide-react';
import { memo, useEffect, useMemo, useRef } from 'react';
import { useRecord, useReplica } from '../replica/index.ts';
import { drag, dropTarget, startDrag } from './drag.ts';
import { highlighted } from '../tasks/targets.ts';
import { OpenInProviderOnHover } from '../shell/open-in-provider.tsx';
import { IconButton } from '../ui/button.tsx';
import { shortDate } from '../ui/dates.ts';
import { useShared } from '../ui/keyed-state.ts';
import { usePageKey, useScrollMemory } from '../ui/scroll-memory.ts';
import { GroupMark } from './group-mark.tsx';
import { leavesOf } from './grouping.ts';
import type { TaskGroup } from './grouping.ts';
import type { TaskCollectionProps } from './task-list.tsx';
import type { ShownFields } from './shown-fields.ts';
import { TaskFacts } from './task-facts.tsx';
import { SubtaskCount, TaskAssignee, TaskPriority, TaskStatus, TextChip } from './task-parts.tsx';
import { taskItemHandlers, useTaskItem } from './task-row.tsx';
import type { TaskItemProps } from './task-row.tsx';
import { useListKeys } from './use-list-keys.ts';

const CARD_ESTIMATE_PX = 104;
const SUBHEADER_ESTIMATE_PX = 28;

const measuredCards = new Map<string, VirtualItem[]>();

interface Entry {
  group: TaskGroup;
  task: Task | null;
}

function entriesOf(group: TaskGroup): Entry[] {
  return leavesOf([group]).flatMap((leaf): Entry[] => [
    ...(leaf === group ? [] : [{ group: leaf, task: null }]),
    ...leaf.tasks.map((task) => ({ group: leaf, task })),
  ]);
}

export function TaskBoard({ groups, onAdd, ...items }: TaskCollectionProps) {
  const taskIds = useMemo(() => [...new Set(leavesOf(groups).flatMap(({ tasks }) => tasks.map(({ id }) => id)))], [groups]);
  useListKeys(taskIds, {
    onOpen: items.onOpen,
    reveal: (id) => document.querySelector(`[data-task-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }),
  });
  const scrollRef = useRef<HTMLDivElement>(null);
  useScrollMemory(scrollRef, `${usePageKey()}/board`);
  return (
    <div ref={scrollRef} data-drag-scroll="" className="flex h-full gap-2 overflow-x-auto px-3 pt-2">
      {groups.map((group) => (
        <Column key={group.id} group={group} onAdd={() => onAdd(group)} {...items} />
      ))}
    </div>
  );
}

function Column({ group, onAdd, ...items }: { group: TaskGroup; onAdd(): void } & Omit<TaskCollectionProps, 'groups' | 'onAdd'>) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const isTarget = useShared(dropTarget, (target) => target?.groupId === group.id);
  const entries = useMemo(() => entriesOf(group), [group]);
  const columnKey = `${usePageKey()}/board/${group.id}`;
  const place = useScrollMemory(scrollRef, columnKey);
  const virtualizer = useVirtualizer({
    count: entries.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => (entries[index]?.task === null ? SUBHEADER_ESTIMATE_PX : CARD_ESTIMATE_PX),
    getItemKey: (index) => (entries[index] ? `${entries[index].group.id}/${entries[index].task?.id}` : index),
    overscan: 5,
    gap: 8,
    initialOffset: place.top,
    initialMeasurementsCache: measuredCards.get(columnKey) ?? [],
  });
  useEffect(
    () => () => {
      measuredCards.set(columnKey, virtualizer.takeSnapshot());
    },
    [columnKey, virtualizer],
  );
  return (
    <section
      data-group-id={group.id}
      aria-label={group.label}
      className={`flex h-full w-82 shrink-0 flex-col rounded-t-lg ${isTarget ? 'bg-active' : 'bg-app/70 dark:bg-hover'}`}
    >
      <header className="flex h-10 shrink-0 items-center gap-2 pr-2 pl-3">
        <GroupMark value={group.value} />
        <span className="truncate font-medium">{group.label}</span>
        <span className="flex-1 text-ink-faint tabular-nums">{group.tasks.length}</span>
        <IconButton label={`New issue in ${group.label}`} className="size-6" onClick={onAdd}>
          <Plus size={14} />
        </IconButton>
      </header>
      <div ref={scrollRef} data-drag-scroll="" className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        <div className="relative" style={{ height: virtualizer.getTotalSize() }}>
          {virtualizer.getVirtualItems().map(({ key, index, start }) => {
            const entry = entries[index];
            return entry ? (
              <div
                key={key}
                ref={virtualizer.measureElement}
                data-index={index}
                className="absolute top-0 left-0 w-full"
                style={{ transform: `translateY(${start}px)` }}
              >
                {entry.task ? <TaskCard task={entry.task} groupId={entry.group.id} {...items} /> : <Subheader group={entry.group} />}
              </div>
            ) : null;
          })}
        </div>
      </div>
    </section>
  );
}

function Subheader({ group }: { group: TaskGroup }) {
  const isTarget = useShared(dropTarget, (target) => target?.groupId === group.id && target.taskId === null);
  return (
    <div
      data-group-id={group.id}
      className={`flex h-7 items-center gap-2 rounded-md px-1 text-mini text-ink-muted ${isTarget ? 'shadow-[inset_0_0_0_1px_var(--accent)]' : ''}`}
    >
      <GroupMark value={group.value} />
      <span className="truncate font-medium">{group.label}</span>
      <span className="text-ink-faint tabular-nums">{group.tasks.length}</span>
    </div>
  );
}

const TaskCard = memo(function TaskCard({ task, groupId, projectId, fields, onOpen, onDrop }: TaskItemProps & { fields: ShownFields }) {
  const { id } = task;
  const { shown } = fields;
  const parent = useRecord('task', shown.has('parent') ? task.parentId : null);
  const hasTop = shown.has('key') && task.key !== null;
  const { isHighlighted, isSelected, isDragged, edge } = useTaskItem(id, groupId);
  const replica = useReplica();
  return (
    <article
      {...taskItemHandlers(id, onOpen)}
      data-task-id={id}
      onPointerDown={(event) => startDrag(event, { taskId: id, groupId, onDrop })}
      onPointerEnter={() => {
        if (drag.value === null) {
          highlighted.set(id);
          void replica.prepareTask(id);
        }
      }}
      className={`group relative flex flex-col gap-2 rounded-lg border bg-panel px-3 py-2.5 select-none dark:bg-raised ${isSelected ? 'border-accent bg-selected' : isHighlighted ? 'border-ink-faint/60' : 'border-line-strong/70'} ${isDragged ? 'opacity-40' : ''}`}
    >
      {edge !== null && <span className={`absolute inset-x-0 h-0.5 rounded bg-accent ${edge === 'above' ? '-top-1.5' : '-bottom-1.5'}`} />}
      {hasTop && (
        <div className="flex h-5 items-center justify-between text-mini text-ink-faint">
          <span className="flex-1 tabular-nums">{task.key}</span>
          <OpenInProviderOnHover url={task.url} className="mr-1" />
          {shown.has('assignee') && <TaskAssignee task={task} />}
        </div>
      )}
      <div className="flex items-start gap-1.5">
        <TaskStatus task={task} projectId={projectId} />
        <span data-title className="line-clamp-3 font-medium">
          {task.title}
        </span>
        {!hasTop && (
          <span className="ml-auto flex items-center">
            <OpenInProviderOnHover url={task.url} className="mr-1" />
            {shown.has('assignee') && <TaskAssignee task={task} />}
          </span>
        )}
      </div>
      {parent && <div className="truncate text-mini text-ink-faint">{parent.title}</div>}
      <div className="flex flex-wrap items-center gap-1.5">
        {shown.has('priority') && <TaskPriority task={task} />}
        <TaskFacts task={task} fields={fields} />
        {shown.has('subIssues') && task.childCount > 0 && <SubtaskCount count={task.childCount} />}
        {shown.has('updated') && <TextChip name="Last updated" text={`Updated ${shortDate(new Date(task.updatedAt))}`} />}
        {shown.has('created') && <TextChip name="Created" text={`Created ${shortDate(new Date(task.createdAt))}`} />}
      </div>
    </article>
  );
});
