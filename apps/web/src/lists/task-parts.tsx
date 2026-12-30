import type { Label, Task } from '@vinyasa/core';
import { CalendarDays } from 'lucide-react';
import type { MouseEvent, ReactNode } from 'react';
import { useQuery, useRecord } from '../replica/index.ts';
import { openPicker } from '../pickers/picker-state.ts';
import type { PickerKind } from '../pickers/picker-state.ts';
import { Dot, ProjectMark } from '../pickers/options.tsx';
import { primaryProjectId, progressOf, statusOf } from '../tasks/statuses.ts';
import { Avatar } from '../ui/avatar.tsx';
import { dayLabel, dueState } from '../ui/dates.ts';
import { PRIORITY_LABEL, PriorityIcon, StatusIcon } from '../ui/icons.tsx';

const DUE_COLOR = { overdue: 'text-danger', soon: 'text-[#d9822b]', later: 'text-ink-faint' };

export function PickerButton(props: {
  kind: PickerKind;
  taskId: string;
  projectId?: string | null;
  label: string;
  children: ReactNode;
  className?: string;
}) {
  const { kind, taskId, projectId, label, children, className = '' } = props;
  const open = (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    openPicker({ kind, taskIds: [taskId], anchor: event.currentTarget, projectId });
  };
  return (
    <button
      type="button"
      tabIndex={-1}
      data-picker={kind}
      aria-label={label}
      title={label}
      onClick={open}
      onPointerDown={(event) => event.stopPropagation()}
      className={`inline-flex shrink-0 items-center justify-center ${className}`}
    >
      {children}
    </button>
  );
}

export function TaskStatus({ task, projectId }: { task: Task; projectId: string | null }) {
  const shownIn = projectId ?? primaryProjectId(task);
  const project = useRecord('project', shownIn);
  const status = statusOf(task, shownIn);
  return (
    <PickerButton kind="status" taskId={task.id} projectId={shownIn} label={`Status: ${status.name}`} className="size-5">
      <StatusIcon kind={status.kind} progress={progressOf(status, project?.statuses ?? [])} />
    </PickerButton>
  );
}

export function TaskPriority({ task }: { task: Task }) {
  return (
    <PickerButton kind="priority" taskId={task.id} label={`Priority: ${PRIORITY_LABEL[task.priority]}`} className="size-5">
      <PriorityIcon priority={task.priority} />
    </PickerButton>
  );
}

export function TaskAssignee({ task }: { task: Task }) {
  const assignee = useRecord('user', task.assigneeId);
  return (
    <PickerButton kind="assignee" taskId={task.id} label={assignee ? `Assigned to ${assignee.name}` : 'No assignee'} className="size-5">
      <Avatar user={assignee} />
    </PickerButton>
  );
}

export function TaskLabels({ task }: { task: Task }) {
  const labels = useQuery(['label'], (store) => task.labelIds.flatMap((id) => store.get('label', id) ?? []), [task.labelIds]);
  if (labels.length === 0) {
    return null;
  }
  if (labels.length > 2) {
    return (
      <Chip>
        <span className="flex -space-x-1">
          {labels.slice(0, 3).map((label) => (
            <Dot key={label.id} color={label.color} />
          ))}
        </span>
        {labels.length} labels
      </Chip>
    );
  }
  return labels.map((label) => <LabelChip key={label.id} label={label} />);
}

export function LabelChip({ label }: { label: Label }) {
  return (
    <Chip>
      <Dot color={label.color} />
      <span className="max-w-28 truncate">{label.name}</span>
    </Chip>
  );
}

export function TaskProject({ task }: { task: Task }) {
  const project = useRecord('project', primaryProjectId(task));
  return project ? (
    <Chip>
      <ProjectMark color={project.color} size={12} />
      <span className="max-w-36 truncate">{project.name}</span>
    </Chip>
  ) : null;
}

export function TaskDueDate({ task }: { task: Task }) {
  if (task.dueOn === null) {
    return null;
  }
  const state = task.completedAt === null ? dueState(task.dueOn) : 'later';
  return (
    <Chip>
      <CalendarDays size={12} className={DUE_COLOR[state]} />
      {dayLabel(task.dueOn)}
    </Chip>
  );
}

export function Chip({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex h-5.5 shrink-0 items-center gap-1.5 rounded-full border border-line-strong px-2 text-mini whitespace-nowrap text-ink-muted">
      {children}
    </span>
  );
}
