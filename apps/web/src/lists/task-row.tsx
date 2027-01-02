import type { Task } from '@vinyasa/core';
import { shortDate } from '@vinyasa/lists';
import { Check, ChevronRight } from 'lucide-react';
import { memo } from 'react';
import type { MouseEvent, PointerEvent } from 'react';
import { useRecord, useReplica } from '../replica/index.ts';
import { openPicker } from '../pickers/picker-state.ts';
import { highlighted, hoveredGroupId, idsWithSelection, selectRange, selection, toggleSelected } from '../tasks/targets.ts';
import { OpenInProviderOnHover } from '../shell/open-in-provider.tsx';
import { useShared } from '../ui/keyed-state.ts';
import { drag, dropTarget, startDrag } from './drag.ts';
import type { DragStart, DropTarget } from './drag.ts';
import type { ShownFields } from './shown-fields.ts';
import { TaskFacts } from './task-facts.tsx';
import { TaskAssignee, TaskPriority, TaskStatus } from './task-parts.tsx';
import { TreeCount, TreeToggle } from './tree-toggle.tsx';
import type { TreePlace } from './tree-toggle.tsx';

export const ROW_HEIGHT = 44;

export interface TaskItemProps {
  task: Task;
  groupId: string;
  projectId: string | null;
  onOpen(taskId: string): void;
  onDrop: DragStart['onDrop'];
}

export const TaskRow = memo(function TaskRow({
  fields,
  toggleId,
  depth,
  branch,
  isLoading,
  hasToggles,
  isDimmed,
  onToggle,
  ...item
}: TaskItemProps & TreePlace & { fields: ShownFields }) {
  const { task, groupId, projectId } = item;
  const { shown, hasKeys } = fields;
  const { id } = task;
  const { isHighlighted, isSelected, isDragged, edge } = useTaskItem(id, groupId);
  const parent = useRecord('task', task.parentId);
  const row = useTaskRow(item);

  return (
    <div
      {...row}
      style={{ height: ROW_HEIGHT }}
      className={`group relative flex items-center gap-2 border-b border-line/60 pr-8 pl-2 select-none ${isSelected ? 'bg-selected' : isHighlighted ? 'bg-hover' : ''} ${isDragged ? 'opacity-40' : isDimmed ? 'opacity-50' : ''}`}
    >
      <DropLine edge={edge} />
      <SelectBox id={id} isSelected={isSelected} />
      <TreeToggle
        task={task}
        toggleId={toggleId}
        depth={depth}
        branch={branch}
        isLoading={isLoading}
        hasToggles={hasToggles}
        onToggle={onToggle}
      />
      {shown.has('key') && hasKeys && <span className="min-w-17 shrink-0 max-md:hidden text-ink-faint tabular-nums">{task.key}</span>}
      <TaskStatus task={task} projectId={projectId} />
      <span data-title className="min-w-0 truncate font-medium">
        {task.title}
      </span>
      {shown.has('parent') && depth === 0 && parent && (
        <span className="flex min-w-0 shrink items-center gap-0.5 truncate text-ink-faint">
          <ChevronRight size={12} className="shrink-0" />
          <span className="truncate">{parent.title}</span>
        </span>
      )}
      {shown.has('subIssues') && <TreeCount task={task} toggleId={toggleId} branch={branch} onToggle={onToggle} />}
      {shown.has('priority') && (
        <span
          className={`flex shrink-0 ${task.priority === 0 ? 'opacity-0 group-hover:opacity-100 group-data-highlighted:opacity-100' : ''}`}
        >
          <TaskPriority task={task} />
        </span>
      )}
      <span className="flex-1" />
      <span className="flex shrink-0 items-center gap-1.5 max-md:hidden">
        <TaskFacts task={task} fields={fields} isActive={isHighlighted} />
      </span>
      {shown.has('assignee') && <TaskAssignee task={task} />}
      {shown.has('updated') && <RowDate label="Last updated" instant={task.updatedAt} />}
      {shown.has('created') && <RowDate label="Created" instant={task.createdAt} />}
      <OpenInProviderOnHover kind="task" record={task} className="absolute right-1.5" />
    </div>
  );
});

function RowDate({ label, instant }: { label: string; instant: string }) {
  const day = shortDate(new Date(instant));
  return (
    <span title={`${label}: ${day}`} className="w-12 shrink-0 text-right max-lg:hidden text-mini text-ink-faint">
      {day}
    </span>
  );
}

export function DropLine({ edge }: { edge: DropTarget['edge'] | null }) {
  return edge === null ? null : (
    <span className={`absolute inset-x-0 z-10 h-0.5 bg-accent ${edge === 'above' ? '-top-px' : '-bottom-px'}`} />
  );
}

export function useTaskItem(id: string, groupId: string) {
  return {
    isHighlighted: useShared(highlighted, (current) => current === id),
    isSelected: useShared(selection, (current) => current.has(id)),
    isDragged: useShared(drag, (current) => current?.taskIds.includes(id) === true),
    edge: useShared(dropTarget, (current) => (current?.taskId === id && current.groupId === groupId ? current.edge : null)),
  };
}

export function useTaskRow({ task: { id }, groupId, onOpen, onDrop }: TaskItemProps) {
  const replica = useReplica();
  return {
    ...taskItemHandlers(id, onOpen),
    onPointerDown: (event: PointerEvent) => startDrag(event, { taskId: id, groupId, onDrop }),
    onPointerEnter() {
      if (drag.value === null) {
        highlighted.set(id);
        hoveredGroupId.set(groupId);
        void replica.prepareTask(id);
      }
    },
    'data-task-id': id,
    'data-group-id': groupId,
    'data-highlighted': useShared(highlighted, (current) => current === id) ? '' : undefined,
    'aria-selected': useShared(selection, (current) => current.has(id)),
    role: 'row',
  };
}

export function taskItemHandlers(id: string, onOpen: (taskId: string) => void) {
  return {
    onClick(event: MouseEvent) {
      if (event.metaKey || event.ctrlKey) {
        window.open(`/issue/${id}`, '_blank');
      } else if (event.shiftKey) {
        selectRange(id);
      } else {
        onOpen(id);
      }
    },
    onContextMenu(event: MouseEvent) {
      event.preventDefault();
      const { clientX: x, clientY: y } = event;
      openPicker({ kind: 'actions', taskIds: idsWithSelection(id), anchor: { getBoundingClientRect: () => new DOMRect(x, y, 0, 0) } });
    },
  };
}

export function SelectBox({ id, isSelected }: { id: string; isSelected: boolean }) {
  return (
    <button
      type="button"
      tabIndex={-1}
      role="checkbox"
      aria-checked={isSelected}
      aria-label="Select"
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        if (event.shiftKey) {
          selectRange(id);
        } else {
          toggleSelected(id);
        }
      }}
      className={`flex size-6 shrink-0 items-center justify-center ${isSelected ? '' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'}`}
    >
      <span
        className={`flex size-3.5 items-center justify-center rounded-[4px] border ${isSelected ? 'border-accent bg-accent text-white' : 'border-ink-faint'}`}
      >
        {isSelected && <Check size={10} strokeWidth={3} />}
      </span>
    </button>
  );
}
