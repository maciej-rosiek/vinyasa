import { isClosed } from '@vinyasa/core';
import type { Task } from '@vinyasa/core';
import {
  PRIORITY_LABEL,
  dayLabel,
  dueState,
  fieldProjectIds,
  keyPropertiesOf,
  primaryProjectId,
  progressOf,
  statusLabelOf,
  statusOf,
} from '@vinyasa/lists';
import { CalendarDays, CalendarRange, CircleDot, Gauge, Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import { LabelChip } from '../lists/task-parts.tsx';
import { Dot, ProjectMark } from '../pickers/options.tsx';
import { openPicker } from '../pickers/picker-state.ts';
import type { PickerKind } from '../pickers/picker-state.ts';
import { useQuery, useRecord, useStore } from '../replica/index.ts';
import { LinkedPullRequests } from '../reviews/linked-pull-requests.tsx';
import { Avatar } from '../ui/avatar.tsx';
import { PriorityIcon, StatusIcon } from '../ui/icons.tsx';
import { ResizablePanel, panelSize } from '../ui/resizable-panel.tsx';
import { CustomProperties } from './custom-properties.tsx';
import { Relations } from './relations.tsx';

const propertiesSize = panelSize('properties', { initial: 272, min: 220, max: 560 });

export function TaskProperties({ task }: { task: Task }) {
  const projectId = primaryProjectId(task);
  const assignee = useRecord('user', task.assigneeId);
  const labels = useQuery(['label'], (store) => task.labelIds.flatMap((id) => store.get('label', id) ?? []), [task.labelIds]);
  const projects = useQuery(['project', 'task'], (store) => fieldProjectIds(store, task).flatMap((id) => store.get('project', id) ?? []), [
    task,
  ]);
  const [project] = projects;
  const store = useStore();
  const keyProperties = keyPropertiesOf(store, [task]);
  const statusLabel = statusLabelOf(store, task, projectId);
  const isInherited = projectId === null;
  const status = statusOf(task, projectId);
  const isLate = task.dueOn !== null && !isClosed(task.statusKind) && dueState(task.dueOn) === 'overdue';
  return (
    <ResizablePanel
      size={propertiesSize}
      edge="left"
      label="Resize the properties"
      className="relative w-full shrink-0 border-line max-md:order-first max-md:border-b md:w-(--panel-width) md:max-w-[60%] md:border-l"
    >
      <aside aria-label="Properties" className="flex flex-col gap-5 px-4 py-6 md:h-full md:overflow-y-auto">
        <LinkedPullRequests key={task.id} taskId={task.id} />
        <Group title="Properties">
          {keyProperties.map(({ id, name, options }) => {
            const chosen = options.find((option) => option.id === task.properties[id]);
            return (
              <PropertyButton
                key={id}
                kind="property"
                task={task}
                propertyId={id}
                label={`${name}: ${chosen?.name ?? 'none'}`}
                name={name}
                icon={chosen ? <Dot color={chosen.color} /> : <CircleDot size={15} />}
                isEmpty={!chosen}
              >
                {chosen?.name ?? `Set ${name.toLowerCase()}`}
              </PropertyButton>
            );
          })}
          <PropertyButton
            kind="status"
            task={task}
            projectId={projectId}
            label={statusLabel}
            name={keyProperties.length > 0 ? statusLabel : undefined}
            icon={<StatusIcon kind={status.kind} progress={progressOf(status, project?.statuses ?? [])} />}
          >
            {status.name}
          </PropertyButton>
          {(project === undefined || project.priorities.length > 0) && (
            <PropertyButton
              kind="priority"
              task={task}
              label="Priority"
              icon={<PriorityIcon priority={task.priority} />}
              isEmpty={task.priority === 0}
            >
              {task.priority === 0 ? 'Set priority' : PRIORITY_LABEL[task.priority]}
            </PropertyButton>
          )}
          <PropertyButton kind="assignee" task={task} label="Assignee" icon={<Avatar user={assignee} />} isEmpty={!assignee}>
            {assignee?.name ?? 'Assign'}
          </PropertyButton>
          {project?.hasEstimate === true && (
            <PropertyButton kind="estimate" task={task} label="Estimate" icon={<Gauge size={15} />} isEmpty={task.estimate === null}>
              {task.estimate === null ? 'Set estimate' : `${task.estimate} points`}
            </PropertyButton>
          )}
          <PropertyButton
            kind="dueOn"
            task={task}
            label="Due date"
            icon={<CalendarDays size={15} className={isLate ? 'text-danger' : ''} />}
            isEmpty={task.dueOn === null}
          >
            {task.dueOn === null ? 'Set due date' : `Due ${dayLabel(task.dueOn)}`}
          </PropertyButton>
          {task.dueOn !== null && (
            <PropertyButton
              kind="startOn"
              task={task}
              label="Start date"
              icon={<CalendarRange size={15} />}
              isEmpty={task.startOn === null}
            >
              {task.startOn === null ? 'Set start date' : `Starts ${dayLabel(task.startOn)}`}
            </PropertyButton>
          )}
        </Group>
        <Group title="Labels">
          <div className="flex flex-wrap items-center gap-1.5 px-2">
            {labels.map((label) => (
              <LabelChip key={label.id} label={label} />
            ))}
            <AddButton kind="labels" task={task} label="Add label" />
          </div>
        </Group>
        <Group title="Projects">
          {projects.map(({ id, name, color }) => (
            <div key={id} className="flex h-7 items-center gap-2 px-2">
              <ProjectMark color={color} />
              <span className={`truncate ${isInherited ? 'text-ink-muted' : ''}`}>{name}</span>
              {isInherited && <span className="shrink-0 text-mini text-ink-faint">from the parent</span>}
            </div>
          ))}
          <div className="px-2">
            <AddButton kind="project" task={task} label="Add to project" />
          </div>
        </Group>
        <CustomProperties task={task} />
        <Relations task={task} />
      </aside>
    </ResizablePanel>
  );
}

export function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-0.5">
      <h3 className="mb-1 px-2 text-mini font-medium text-ink-faint">{title}</h3>
      {children}
    </section>
  );
}

function PropertyButton(props: {
  kind: PickerKind;
  task: Task;
  projectId?: string | null;
  propertyId?: string;
  label: string;
  name?: string | undefined;
  icon: ReactNode;
  isEmpty?: boolean;
  children: ReactNode;
}) {
  const { kind, task, projectId, propertyId, label, name, icon, isEmpty = false, children } = props;
  return (
    <button
      type="button"
      data-picker={kind}
      aria-label={label}
      onClick={(event) => openPicker({ kind, taskIds: [task.id], anchor: event.currentTarget, projectId, propertyId })}
      className={`flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-left hover:bg-active ${isEmpty ? 'text-ink-faint' : ''}`}
    >
      <span className="flex w-4.5 shrink-0 justify-center">{icon}</span>
      <span className="truncate">{children}</span>
      {name !== undefined && <FieldName>{name}</FieldName>}
    </button>
  );
}

function FieldName({ children }: { children: ReactNode }) {
  return <span className="ml-auto shrink-0 text-mini text-ink-faint">{children}</span>;
}

function AddButton({ kind, task, label }: { kind: PickerKind; task: Task; label: string }) {
  return (
    <button
      type="button"
      data-picker={kind}
      onClick={(event) => openPicker({ kind, taskIds: [task.id], anchor: event.currentTarget })}
      className="inline-flex h-6 items-center gap-1 rounded-full px-1.5 text-mini text-ink-faint hover:bg-active hover:text-ink"
    >
      <Plus size={13} /> {label}
    </button>
  );
}
