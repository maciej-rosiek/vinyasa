import type { Task } from '@vinyasa/core';
import { KIND_ORDER, STATUS_KIND_LABEL, commonProjectId, commonStatusLabel, fieldProjectIds, statusOf, statusesOf } from '@vinyasa/lists';
import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'wouter';
import { useQuery, useStore } from '../replica/index.ts';
import { useActions } from '../tasks/actions.ts';
import { PropertyPicker } from '../tasks/property-editor.tsx';
import { StatusIcon } from '../ui/icons.tsx';
import { useSharedValue } from '../ui/keyed-state.ts';
import { Menu } from '../ui/menu.tsx';
import type { MenuProps } from '../ui/menu.tsx';
import {
  NONE,
  dayOptions,
  estimateOptions,
  priorityFrom,
  priorityOptions,
  statusOptions,
  typedDayOptions,
  typedEstimateOptions,
  useLabelOptions,
  useProjectOptions,
  useUserOptions,
} from './options.tsx';
import { closePicker, openedPicker } from './picker-state.ts';
import type { OpenedPicker } from './picker-state.ts';
import { TaskActionsMenu } from './task-actions-menu.tsx';

export function TaskPickerHost() {
  const opened = useSharedValue(openedPicker);
  const [path] = useLocation();
  useEffect(() => closePicker, [path]);
  return opened === null ? null : <TaskPicker key={`${opened.kind}/${opened.taskIds.join()}`} opened={opened} />;
}

function TaskPicker({ opened }: { opened: OpenedPicker }) {
  const tasks = useQuery(['task'], (store) => opened.taskIds.flatMap((id) => store.get('task', id) ?? []), [opened]);
  const shared = { anchor: opened.anchor, onClose: closePicker };
  switch (opened.kind) {
    case 'status':
      return <StatusPicker {...shared} tasks={tasks} projectId={opened.projectId} />;
    case 'priority':
      return <PriorityPicker {...shared} tasks={tasks} />;
    case 'assignee':
      return <AssigneePicker {...shared} tasks={tasks} />;
    case 'labels':
      return <LabelPicker {...shared} tasks={tasks} />;
    case 'project':
      return <ProjectPicker {...shared} tasks={tasks} />;
    case 'dueOn':
    case 'startOn':
      return <DayPicker {...shared} tasks={tasks} field={opened.kind} />;
    case 'estimate':
      return <EstimatePicker {...shared} tasks={tasks} />;
    case 'property':
      return opened.propertyId === undefined ? null : <PropertyPicker {...shared} tasks={tasks} propertyId={opened.propertyId} />;
    case 'actions':
      return <TaskActionsMenu {...shared} tasks={tasks} />;
  }
}

type PickerProps = Pick<MenuProps, 'anchor' | 'onClose'> & { tasks: Task[] };

function common<T>(tasks: Task[], read: (task: Task) => T): T | undefined {
  const values = new Set(tasks.map(read));
  const [first] = values;
  return values.size === 1 ? first : undefined;
}

function idsOf(tasks: Task[]): string[] {
  return tasks.map(({ id }) => id);
}

function StatusPicker({ tasks, projectId: scopedProjectId, ...menu }: PickerProps & { projectId?: string | null }) {
  const actions = useActions();
  const projectId = scopedProjectId === undefined ? commonProjectId(tasks) : scopedProjectId;
  const statuses = useQuery(['project'], (store) => (projectId === undefined ? null : statusesOf(store, projectId)), [projectId]);
  const placeholder = `Change ${commonStatusLabel(useStore(), tasks, projectId ?? undefined).toLowerCase()}...`;
  if (projectId === undefined || statuses === null) {
    const kind = common(tasks, ({ statusKind }) => statusKind);
    const options = KIND_ORDER.map((candidate) => ({
      id: candidate,
      label: STATUS_KIND_LABEL[candidate],
      icon: <StatusIcon kind={candidate} />,
      checked: candidate === kind,
    }));
    return (
      <Menu
        {...menu}
        options={options}
        placeholder={placeholder}
        shortcut="S"
        onChoose={(id) => {
          const chosen = KIND_ORDER.find((candidate) => candidate === id);
          if (chosen) {
            actions.setStatusKind(idsOf(tasks), chosen);
          }
        }}
      />
    );
  }
  const currentId = common(tasks, (task) => statusOf(task, projectId).id) ?? null;
  return (
    <Menu
      {...menu}
      options={statusOptions(statuses, currentId)}
      placeholder={placeholder}
      shortcut="S"
      onChoose={(id) => actions.setStatus(idsOf(tasks), projectId, id)}
    />
  );
}

function PriorityPicker({ tasks, ...menu }: PickerProps) {
  const actions = useActions();
  const allowed = useQuery(
    ['project', 'task'],
    (store) => {
      const projectId = common(tasks, (task) => fieldProjectIds(store, task)[0]);
      return projectId === undefined ? undefined : store.get('project', projectId)?.priorities;
    },
    [tasks],
  );
  const options = priorityOptions(
    common(tasks, ({ priority }) => priority) ?? null,
    allowed && allowed.length > 0 ? [0, ...allowed] : allowed,
  );
  return (
    <Menu
      {...menu}
      options={options}
      placeholder={options.length === 0 ? 'This project has no priority field' : 'Change priority...'}
      shortcut="P"
      onChoose={(id) => actions.update(idsOf(tasks), { priority: priorityFrom(id) })}
    />
  );
}

function AssigneePicker({ tasks, ...menu }: PickerProps) {
  const actions = useActions();
  const options = useUserOptions(
    common(tasks, ({ assigneeId }) => assigneeId),
    { workspaces: useStore().workspacesOf(tasks) },
  );
  return (
    <Menu
      {...menu}
      options={options}
      placeholder="Assign to..."
      shortcut="A"
      onChoose={(id) => actions.update(idsOf(tasks), { assigneeId: id === NONE ? null : id })}
    />
  );
}

function LabelPicker({ tasks, ...menu }: PickerProps) {
  const actions = useActions();
  const shared = useMemo(() => (tasks[0]?.labelIds ?? []).filter((id) => tasks.every(({ labelIds }) => labelIds.includes(id))), [tasks]);
  const options = useLabelOptions(shared, useStore().workspacesOf(tasks));
  return (
    <Menu
      {...menu}
      isMultiple
      options={options}
      placeholder="Change labels..."
      shortcut="L"
      onChoose={(id) => actions.setLabel(idsOf(tasks), id, !shared.includes(id))}
    />
  );
}

function ProjectPicker({ tasks, ...menu }: PickerProps) {
  const actions = useActions();
  const shared = (tasks[0]?.placements ?? [])
    .map(({ projectId }) => projectId)
    .filter((id) => tasks.every(({ placements }) => placements.some(({ projectId }) => projectId === id)));
  const [selectedFirst] = useState(shared);
  const parentIds = tasks.flatMap(({ parentId }) => parentId ?? []);
  const workspaces = useStore().workspacesOf(tasks);
  return (
    <Menu
      {...menu}
      isMultiple
      options={useProjectOptions(shared, { selectedFirst, parentIds, workspaces })}
      placeholder="Add to or remove from project..."
      onChoose={(id) => actions.setProject(idsOf(tasks), id, !shared.includes(id))}
    />
  );
}

function DayPicker({ tasks, field, ...menu }: PickerProps & { field: 'dueOn' | 'startOn' }) {
  const actions = useActions();
  return (
    <Menu
      {...menu}
      options={dayOptions(common(tasks, (task) => task[field]) ?? null)}
      optionsFor={typedDayOptions}
      placeholder="Try: friday, 3 days, 24 dec"
      onChoose={(id) => actions.update(idsOf(tasks), { [field]: id === NONE ? null : id })}
    />
  );
}

function EstimatePicker({ tasks, ...menu }: PickerProps) {
  const actions = useActions();
  return (
    <Menu
      {...menu}
      options={estimateOptions(common(tasks, ({ estimate }) => estimate) ?? null)}
      optionsFor={typedEstimateOptions}
      placeholder="Set estimate..."
      shortcut="E"
      onChoose={(id) => actions.update(idsOf(tasks), { estimate: id === NONE ? null : Number(id) })}
    />
  );
}
