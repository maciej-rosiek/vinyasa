import { isClosed } from '@vinyasa/core';
import type { Label, Property, Task } from '@vinyasa/core';
import {
  PRIORITY_LABEL,
  dayLabel,
  dueState,
  isFilled,
  keyPropertiesOf,
  optionIdsOf,
  primaryProjectId,
  progressOf,
  statusLabelOf,
  statusOf,
  valueOf,
} from '@vinyasa/lists';
import { CalendarDays } from 'lucide-react';
import type { MouseEvent, ReactNode } from 'react';
import { useQuery, useRecord, useStore } from '../replica/index.ts';
import { openPicker } from '../pickers/picker-state.ts';
import type { PickerKind } from '../pickers/picker-state.ts';
import { Dot, ProjectMark } from '../pickers/options.tsx';
import { idsWithSelection } from '../tasks/targets.ts';
import { Avatar } from '../ui/avatar.tsx';
import { PriorityIcon, StatusIcon } from '../ui/icons.tsx';

export const CELL_BUTTON = 'h-full w-full min-w-0 shrink! justify-start! gap-1.5 px-2 text-left hover:bg-active';

const DUE_COLOR = { overdue: 'text-danger', soon: 'text-[#d9822b]', later: 'text-ink-faint' };

export function PickerButton(props: {
  kind: PickerKind;
  taskId: string;
  projectId?: string | null;
  propertyId?: string;
  label: string;
  children: ReactNode;
  className?: string;
}) {
  const { kind, taskId, projectId, propertyId, label, children, className = '' } = props;
  const open = (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    openPicker({
      kind,
      taskIds: idsWithSelection(taskId),
      anchor: event.currentTarget,
      projectId,
      ...(propertyId === undefined ? {} : { propertyId }),
    });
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

export function TaskStatus({ task, projectId, isCell = false }: { task: Task; projectId: string | null; isCell?: boolean }) {
  const shownIn = projectId ?? primaryProjectId(task);
  const project = useRecord('project', shownIn);
  const store = useStore();
  const status = statusOf(task, shownIn);
  return (
    <PickerButton
      kind="status"
      taskId={task.id}
      projectId={shownIn}
      label={`${statusLabelOf(store, task, shownIn)}: ${status.name}`}
      className={isCell ? CELL_BUTTON : 'size-5'}
    >
      <StatusIcon kind={status.kind} progress={progressOf(status, project?.statuses ?? [])} />
      {isCell && <span className="truncate">{status.name}</span>}
    </PickerButton>
  );
}

export function TaskPriority({ task, isCell = false }: { task: Task; isCell?: boolean }) {
  return (
    <PickerButton
      kind="priority"
      taskId={task.id}
      label={`Priority: ${PRIORITY_LABEL[task.priority]}`}
      className={isCell ? CELL_BUTTON : 'size-5'}
    >
      <PriorityIcon priority={task.priority} />
      {isCell && task.priority !== 0 && <span className="truncate">{PRIORITY_LABEL[task.priority]}</span>}
    </PickerButton>
  );
}

export function TaskAssignee({ task, isCell = false }: { task: Task; isCell?: boolean }) {
  const assignee = useRecord('user', task.assigneeId);
  return (
    <PickerButton
      kind="assignee"
      taskId={task.id}
      label={assignee ? `Assigned to ${assignee.name}` : 'No assignee'}
      className={isCell ? CELL_BUTTON : 'size-5'}
    >
      <Avatar user={assignee} />
      {isCell && assignee && <span className="truncate">{assignee.name}</span>}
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
  const state = isClosed(task.statusKind) ? 'later' : dueState(task.dueOn);
  return (
    <Chip>
      <CalendarDays size={12} className={DUE_COLOR[state]} />
      {dayLabel(task.dueOn)}
    </Chip>
  );
}

const CHIP =
  'inline-flex h-5.5 shrink-0 items-center gap-1.5 rounded-full border border-line-strong px-2 text-mini whitespace-nowrap text-ink-muted';

export function Chip({ children, title }: { children: ReactNode; title?: string }) {
  return (
    <span title={title} className={CHIP}>
      {children}
    </span>
  );
}

export function TaskProperty({ task, property }: { task: Task; property: Property }) {
  const value = valueOf(task, property);
  const names = useQuery(
    ['user'],
    (store) => (property.type === 'people' && Array.isArray(value) ? value.flatMap((id) => store.get('user', id)?.name ?? []) : []),
    [property, value],
  );
  if (value === null) {
    return null;
  }
  switch (property.type) {
    case 'select':
    case 'multiSelect': {
      const chosenIds = optionIdsOf(task, property);
      return property.options
        .filter(({ id }) => chosenIds.includes(id))
        .map(({ id, name, color }) => (
          <PropertyChip key={id} task={task} property={property} text={name}>
            <Dot color={color} />
            <span className="max-w-36 truncate">{name}</span>
          </PropertyChip>
        ));
    }
    case 'people':
      return <PropertyChip task={task} property={property} text={names.join(', ')} />;
    case 'date':
      return <PropertyChip task={task} property={property} text={`${property.name} ${dayLabel(String(value))}`} />;
    case 'number':
      return <TextChip name={property.name} text={`${property.name} ${value}`} />;
    default:
      return <TextChip name={property.name} text={String(value)} />;
  }
}

function PropertyChip(props: { task: Task; property: Property; text: string; children?: ReactNode }) {
  const { task, property, text, children = <span className="max-w-36 truncate">{text}</span> } = props;
  return (
    <PickerButton
      kind="property"
      taskId={task.id}
      propertyId={property.id}
      label={`${property.name}: ${text}`}
      className={`${CHIP} hover:bg-active hover:text-ink`}
    >
      {children}
    </PickerButton>
  );
}

export function EmptyKeyProperties({ task, properties }: { task: Task; properties: readonly Property[] }) {
  const store = useStore();
  const available = keyPropertiesOf(store, [task]);
  return available
    .filter(({ id }) => properties.some((property) => property.id === id) && !isFilled(task.properties[id]))
    .map((property) => (
      <PickerButton
        key={property.id}
        kind="property"
        taskId={task.id}
        propertyId={property.id}
        label={`${property.name}: none`}
        className={`${CHIP} border-dashed text-ink-faint hover:bg-active hover:text-ink`}
      >
        {property.name}
      </PickerButton>
    ));
}

export function TextChip({ name, text }: { name: string; text: string }) {
  return (
    <Chip title={`${name}: ${text}`}>
      <span className="max-w-36 truncate">{text}</span>
    </Chip>
  );
}

export function Estimate({ points }: { points: number }) {
  return (
    <span
      title={`${points} points`}
      className="inline-flex h-5.5 shrink-0 items-center rounded-full border border-line-strong px-2 text-mini text-ink-muted tabular-nums"
    >
      {points}
    </span>
  );
}

export function SubtaskCount({ count }: { count: number }) {
  return (
    <span
      title={`${count} sub-issues`}
      className="inline-flex h-5 shrink-0 items-center gap-1 rounded-full border border-line-strong px-1.5 text-micro text-ink-muted"
    >
      <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
        <path d="M2 1v5.5A1.5 1.5 0 0 0 3.5 8H5" />
        <circle cx="7.5" cy="8" r="1.5" />
      </svg>
      {count}
    </span>
  );
}
