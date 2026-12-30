import { useVirtualizer } from '@tanstack/react-virtual';
import { Plus } from 'lucide-react';
import { memo, useMemo, useRef } from 'react';
import { useReplica } from '../replica/index.ts';
import { drag, dropTarget, startDrag } from './drag.ts';
import { highlighted } from '../tasks/targets.ts';
import { OpenInProviderOnHover } from '../shell/open-in-provider.tsx';
import { IconButton } from '../ui/button.tsx';
import { useShared } from '../ui/keyed-state.ts';
import { GroupMark } from './group-mark.tsx';
import type { TaskGroup } from './grouping.ts';
import type { TaskCollectionProps } from './task-list.tsx';
import { TaskAssignee, TaskDueDate, TaskLabels, TaskPriority, TaskProject, TaskStatus } from './task-parts.tsx';
import { Estimate, SubtaskCount, taskItemHandlers, useTaskItem } from './task-row.tsx';
import type { TaskItemProps } from './task-row.tsx';
import { useListKeys } from './use-list-keys.ts';

const CARD_ESTIMATE_PX = 104;

export function TaskBoard({ groups, onAdd, ...items }: TaskCollectionProps) {
  const taskIds = useMemo(() => [...new Set(groups.flatMap(({ tasks }) => tasks.map(({ id }) => id)))], [groups]);
  useListKeys(taskIds, {
    onOpen: items.onOpen,
    reveal: (id) => document.querySelector(`[data-task-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }),
  });
  return (
    <div data-drag-scroll="" className="flex h-full gap-2 overflow-x-auto px-3 pt-2">
      {groups.map((group) => (
        <Column key={group.id} group={group} onAdd={() => onAdd(group)} {...items} />
      ))}
    </div>
  );
}

function Column({ group, onAdd, ...items }: { group: TaskGroup; onAdd(): void } & Omit<TaskCollectionProps, 'groups' | 'onAdd'>) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const isTarget = useShared(dropTarget, (target) => target?.groupId === group.id);
  const virtualizer = useVirtualizer({
    count: group.tasks.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => CARD_ESTIMATE_PX,
    getItemKey: (index) => group.tasks[index]?.id ?? index,
    overscan: 5,
    gap: 8,
  });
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
            const task = group.tasks[index];
            return task ? (
              <div
                key={key}
                ref={virtualizer.measureElement}
                data-index={index}
                className="absolute top-0 left-0 w-full"
                style={{ transform: `translateY(${start}px)` }}
              >
                <TaskCard task={task} groupId={group.id} {...items} />
              </div>
            ) : null;
          })}
        </div>
      </div>
    </section>
  );
}

const TaskCard = memo(function TaskCard({
  task,
  groupId,
  projectId,
  hasPriority,
  onOpen,
  onDrop,
}: TaskItemProps & { hasPriority: boolean }) {
  const { id } = task;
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
      <div className="flex h-5 items-center justify-between text-mini text-ink-faint">
        <span className="flex-1 tabular-nums">{task.key}</span>
        <OpenInProviderOnHover url={task.url} className="mr-1" />
        <TaskAssignee task={task} />
      </div>
      <div className="flex items-start gap-1.5">
        <TaskStatus task={task} projectId={projectId} />
        <span data-title className="line-clamp-3 font-medium">
          {task.title}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {hasPriority && <TaskPriority task={task} />}
        <TaskLabels task={task} />
        {projectId === null && <TaskProject task={task} />}
        <TaskDueDate task={task} />
        {task.estimate !== null && <Estimate points={task.estimate} />}
        {task.childCount > 0 && <SubtaskCount count={task.childCount} />}
      </div>
    </article>
  );
});
