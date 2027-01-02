import { isClosed, positionAmongSiblings } from '@vinyasa/core';
import type { Task } from '@vinyasa/core';
import { keyPropertiesOf, neighborsAtDrop, neighborsToward } from '@vinyasa/lists';
import type { Neighbors } from '@vinyasa/lists';
import { useEffect, useMemo } from 'react';
import { useLocation } from 'wouter';
import { startDrag } from '../lists/drag.ts';
import type { DragStart } from '../lists/drag.ts';
import { TaskAssignee, TaskProperty, TaskStatus } from '../lists/task-parts.tsx';
import { DropLine, SelectBox, taskItemHandlers, useTaskItem } from '../lists/task-row.tsx';
import { useQuery } from '../replica/index.ts';
import { OpenInProviderOnHover } from '../shell/open-in-provider.tsx';
import { useShared } from '../ui/keyed-state.ts';
import { useShortcuts } from '../ui/shortcuts.ts';
import { useActions } from './actions.ts';
import { clearSelection, selection } from './targets.ts';
import { useArrangement } from './use-arrangement.ts';

export function SubIssues({ parentId }: { parentId: string }) {
  const [, navigate] = useLocation();
  const actions = useActions();
  const children = useQuery(
    ['task'],
    (store) => store.childrenOf(parentId).toSorted((left, right) => positionAmongSiblings(left) - positionAmongSiblings(right)),
    [parentId],
  );
  const ids = useMemo(() => children.map(({ id }) => id), [children]);
  const arrange = (moved: string[], neighbors: Neighbors | null) => {
    if (neighbors) {
      actions.arrangeSubIssues(parentId, moved, neighbors);
    }
  };
  useArrangement(ids, (moved, direction) => arrange(moved, neighborsToward(ids, moved, direction)));

  const hasSelection = useShared(selection, (selected) => selected.size > 0);
  useShortcuts(hasSelection ? { escape: clearSelection } : {});
  useEffect(() => clearSelection, [parentId]);

  if (children.length === 0) {
    return null;
  }
  const done = children.filter(({ statusKind }) => isClosed(statusKind)).length;
  return (
    <section className="mt-6" aria-label="Sub-issues">
      <h2 className="mb-1 flex items-center gap-2 font-medium">
        Sub-issues
        <span className="font-normal text-ink-faint tabular-nums">
          {done}/{children.length}
        </span>
      </h2>
      <div className="divide-y divide-line/70 border-y border-line/70">
        {children.map((task) => (
          <SubIssue
            key={task.id}
            task={task}
            groupId={`sub-issues/${parentId}`}
            onOpen={(id) => navigate(`/issue/${id}`)}
            onDrop={({ taskIds }, { taskId, edge }) => {
              if (taskId !== null && !taskIds.includes(taskId)) {
                arrange(taskIds, neighborsAtDrop(ids, taskIds, { taskId, edge }));
              }
            }}
          />
        ))}
      </div>
    </section>
  );
}

interface SubIssueProps {
  task: Task;
  groupId: string;
  onOpen(taskId: string): void;
  onDrop: DragStart['onDrop'];
}

function SubIssue({ task, groupId, onOpen, onDrop }: SubIssueProps) {
  const { id } = task;
  const { isSelected, isDragged, edge } = useTaskItem(id, groupId);
  const keyProperties = useQuery(['project'], (store) => keyPropertiesOf(store, [task]), [task]);
  return (
    <div
      {...taskItemHandlers(id, onOpen)}
      onPointerDown={(event) => startDrag(event, { taskId: id, groupId, onDrop })}
      onKeyDown={(event) => event.key === 'Enter' && onOpen(id)}
      data-task-id={id}
      data-group-id={groupId}
      role="link"
      tabIndex={0}
      className={`group relative flex h-10 items-center gap-2 px-1.5 select-none ${isSelected ? 'bg-selected' : 'hover:bg-hover'} ${isDragged ? 'opacity-40' : ''}`}
    >
      <DropLine edge={edge} />
      <span className="absolute -left-6">
        <SelectBox id={id} isSelected={isSelected} />
      </span>
      <TaskStatus task={task} projectId={null} />
      {task.key !== null && <span className="text-ink-faint">{task.key}</span>}
      <span data-title className="min-w-0 flex-1 truncate">
        {task.title}
      </span>
      {keyProperties.map((property) => (
        <TaskProperty key={property.id} task={task} property={property} />
      ))}
      <TaskAssignee task={task} />
      <OpenInProviderOnHover kind="task" record={task} className="absolute -right-6" />
    </div>
  );
}
