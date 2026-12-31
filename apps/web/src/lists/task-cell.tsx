import type { Property, Task } from '@vinyasa/core';
import { dayLabel, hasField, shortDate } from '@vinyasa/lists';
import type { ColumnField, PropertyField } from '@vinyasa/lists';
import type { ReactNode } from 'react';
import type { PickerKind } from '../pickers/picker-state.ts';
import { useQuery, useRecord } from '../replica/index.ts';
import { TaskPullRequests } from '../reviews/task-pull-requests.tsx';
import { PropertyEditor } from '../tasks/property-editor.tsx';
import { CELL_BUTTON, PickerButton, TaskAssignee, TaskDueDate, TaskLabels, TaskPriority, TaskProject, TaskStatus } from './task-parts.tsx';

export interface TaskCellProps {
  task: Task;
  field: ColumnField;
  projectId: string | null;
  properties: ReadonlyMap<PropertyField, Property>;
}

export function TaskCell({ task, field, projectId, properties }: TaskCellProps) {
  switch (field) {
    case 'status':
      return <TaskStatus task={task} projectId={projectId} isCell />;
    case 'assignee':
      return <TaskAssignee task={task} isCell />;
    case 'priority':
      return <TaskPriority task={task} isCell />;
    case 'due':
      return (
        <PickerCell kind="dueOn" task={task} label={withValue('Due date', task.dueOn && dayLabel(task.dueOn))}>
          <TaskDueDate task={task} />
        </PickerCell>
      );
    case 'start':
      return (
        <PickerCell kind="startOn" task={task} label={withValue('Start date', task.startOn && dayLabel(task.startOn))}>
          {task.startOn !== null && dayLabel(task.startOn)}
        </PickerCell>
      );
    case 'label':
      return <LabelsCell task={task} />;
    case 'project':
      return <ProjectCell task={task} />;
    case 'estimate':
      return (
        <PickerCell kind="estimate" task={task} label={withValue('Estimate', task.estimate)}>
          {task.estimate}
        </PickerCell>
      );
    case 'pullRequest':
      return (
        <span className="flex min-w-0 px-2">
          <TaskPullRequests taskId={task.id} />
        </span>
      );
    case 'creator':
      return <CreatorCell userId={task.creatorId} />;
    case 'created':
      return <TextCell>{shortDate(new Date(task.createdAt))}</TextCell>;
    case 'updated':
      return <TextCell>{shortDate(new Date(task.updatedAt))}</TextCell>;
    default: {
      const property = properties.get(field);
      return property ? <PropertyCell task={task} property={property} /> : null;
    }
  }
}

function withValue(name: string, value: string | number | null): string {
  return `${name}: ${value ?? 'none'}`;
}

function LabelsCell({ task }: { task: Task }) {
  const names = useQuery(['label'], (store) => task.labelIds.flatMap((id) => store.get('label', id)?.name ?? []), [task.labelIds]);
  return (
    <PickerCell kind="labels" task={task} label={withValue('Labels', names.join(', ') || null)}>
      <TaskLabels task={task} />
    </PickerCell>
  );
}

function ProjectCell({ task }: { task: Task }) {
  const names = useQuery(['project'], (store) => task.placements.flatMap(({ projectId }) => store.get('project', projectId)?.name ?? []), [
    task.placements,
  ]);
  return (
    <PickerCell kind="project" task={task} label={withValue('Projects', names.join(', ') || null)}>
      <TaskProject task={task} />
    </PickerCell>
  );
}

function PickerCell({ kind, task, label, children }: { kind: PickerKind; task: Task; label: string; children: ReactNode }) {
  return (
    <PickerButton kind={kind} taskId={task.id} label={label} className={`overflow-hidden ${CELL_BUTTON}`}>
      {children}
    </PickerButton>
  );
}

function TextCell({ children }: { children: ReactNode }) {
  return <span className="truncate px-2 text-ink-muted">{children}</span>;
}

function CreatorCell({ userId }: { userId: string | null }) {
  return <TextCell>{useRecord('user', userId)?.name}</TextCell>;
}

function PropertyCell({ task, property }: { task: Task; property: Property }) {
  const isAvailable = useQuery(['project'], (store) => hasField(store, task, property.id), [task, property.id]);
  return isAvailable ? (
    <div
      className="flex h-full w-full min-w-0 items-center px-2"
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <PropertyEditor task={task} property={property} value={task.properties[property.id] ?? null} emptyLabel="" />
    </div>
  ) : null;
}
