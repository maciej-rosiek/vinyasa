import { isEmptyDocument } from '@vinyasa/core';
import { PRIORITY_LABEL, STATUS_LABEL, dayLabel, progressOf, statusesOf } from '@vinyasa/lists';
import { CalendarDays, CornerDownRight, Tag } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { useLocation } from 'wouter';
import {
  NONE,
  ProjectMark,
  dayOptions,
  priorityFrom,
  priorityOptions,
  statusOptions,
  typedDayOptions,
  useLabelOptions,
  useProjectOptions,
  useUserOptions,
} from '../pickers/options.tsx';
import { useQuery, useRecord } from '../replica/index.ts';
import { RichTextEditor } from '../rich-text/index.tsx';
import { Avatar } from '../ui/avatar.tsx';
import { Button } from '../ui/button.tsx';
import { Dialog } from '../ui/dialog.tsx';
import { PriorityIcon, StatusIcon } from '../ui/icons.tsx';
import { useSharedValue } from '../ui/keyed-state.ts';
import { Menu } from '../ui/menu.tsx';
import type { MenuProps } from '../ui/menu.tsx';
import { showToast } from '../ui/toasts.tsx';
import { emptyTask, useActions } from './actions.ts';
import type { NewTask } from './actions.ts';
import { composer } from './composer-state.ts';

export function ComposerHost() {
  const defaults = useSharedValue(composer);
  return defaults && <Composer defaults={defaults} />;
}

function Composer({ defaults }: { defaults: Partial<NewTask> }) {
  const actions = useActions();
  const [, navigate] = useLocation();
  const [task, setTask] = useState<NewTask>(() => ({ ...emptyTask(), ...defaults }));
  const [createsMore, setCreatesMore] = useState(false);
  const [round, setRound] = useState(0);
  const change = (part: Partial<NewTask>) => setTask((current) => ({ ...current, ...part }));
  const project = useRecord('project', task.projectId);
  const parent = useRecord('task', task.parentId);
  const statuses = useQuery(['project'], (store) => statusesOf(store, task.projectId), [task.projectId]);
  const status = statuses.find(({ id }) => id === task.statusId) ?? statuses.find(({ kind }) => kind === 'unstarted') ?? statuses[0];
  const assignee = useRecord('user', task.assigneeId);
  const labels = useLabelOptions(task.labelIds);
  const close = () => composer.set(null);

  function create(): void {
    const title = task.title.trim();
    if (title === '') {
      return;
    }
    const id = actions.create({
      ...task,
      title,
      statusId: status?.id ?? null,
      description: task.description && !isEmptyDocument(task.description) ? task.description : null,
    });
    showToast({ title: 'Issue created', detail: title, action: { label: 'Open issue', run: () => navigate(`/issue/${id}`) } });
    if (createsMore) {
      change({ title: '', description: emptyTask().description });
      setRound(round + 1);
    } else {
      close();
    }
  }

  return (
    <Dialog label="New issue" onClose={close} hasCloseButton>
      <div className="flex items-center gap-2 px-4 pt-4 text-ink-muted">
        <PropertyMenu
          button={
            <>
              {project ? <ProjectMark color={project.color} /> : null}
              {project?.name ?? 'No project'}
            </>
          }
          options={useProjectOptions(task.projectId === null ? [] : [task.projectId], {
            withNone: true,
            parentIds: task.parentId === null ? [] : [task.parentId],
          })}
          placeholder="Project..."
          onChoose={(id) => change({ projectId: id === NONE ? null : id, statusId: null })}
        />
        {parent && (
          <span className="flex min-w-0 items-center gap-1">
            <CornerDownRight size={13} />
            <span className="truncate">Sub-issue of {parent.title}</span>
          </span>
        )}
        {!parent && <span>New issue</span>}
      </div>
      <div className="px-4 pt-3">
        <input
          key={`title/${round}`}
          autoFocus
          aria-label="Title"
          placeholder="Issue title"
          value={task.title}
          onChange={(event) => change({ title: event.target.value })}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              create();
            }
          }}
          className="w-full bg-transparent text-lg font-semibold placeholder:text-ink-faint"
        />
        <div className="compact mt-2 max-h-[36vh] min-h-24 overflow-y-auto">
          <RichTextEditor
            hasTables
            key={`description/${round}`}
            label="Description"
            body={task.description ?? { type: 'doc' }}
            placeholder="Add a description..."
            onChange={(description) => change({ description })}
            onSubmit={create}
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 px-4 pt-2 pb-4">
        {status && (
          <PropertyMenu
            button={
              <>
                <StatusIcon kind={status.kind} progress={progressOf(status, statuses)} />
                {status.name}
              </>
            }
            options={statusOptions(statuses, status.id)}
            placeholder={`${project?.statusLabel ?? STATUS_LABEL}...`}
            onChoose={(statusId) => change({ statusId })}
          />
        )}
        {(project === undefined ? task.projectId === null : project.priorities.length > 0) && (
          <PropertyMenu
            button={
              <>
                <PriorityIcon priority={task.priority} />
                {task.priority === 0 ? 'Priority' : PRIORITY_LABEL[task.priority]}
              </>
            }
            options={priorityOptions(task.priority, project?.priorities)}
            placeholder="Priority..."
            onChoose={(id) => change({ priority: priorityFrom(id) })}
          />
        )}
        <PropertyMenu
          button={
            <>
              <Avatar user={assignee} size={16} />
              {assignee?.name ?? 'Assignee'}
            </>
          }
          options={useUserOptions(task.assigneeId)}
          placeholder="Assignee..."
          onChoose={(id) => change({ assigneeId: id === NONE ? null : id })}
        />
        <PropertyMenu
          isMultiple
          button={
            <>
              <Tag size={13} />
              {task.labelIds.length === 0
                ? 'Labels'
                : labels
                    .filter(({ checked }) => checked)
                    .map(({ label }) => label)
                    .join(', ')}
            </>
          }
          options={labels}
          placeholder="Labels..."
          onChoose={(id) =>
            change({ labelIds: task.labelIds.includes(id) ? task.labelIds.filter((labelId) => labelId !== id) : [...task.labelIds, id] })
          }
        />
        <PropertyMenu
          button={
            <>
              <CalendarDays size={13} />
              {task.dueOn === null ? 'Due date' : dayLabel(task.dueOn)}
            </>
          }
          options={dayOptions(task.dueOn)}
          optionsFor={typedDayOptions}
          placeholder="Try: friday, 3 days, 24 dec"
          onChoose={(id) => change({ dueOn: id === NONE ? null : id })}
        />
      </div>
      <div className="flex items-center justify-end gap-4 border-t border-line px-4 py-3">
        <label className="flex items-center gap-2 text-ink-muted">
          <input
            type="checkbox"
            checked={createsMore}
            onChange={(event) => setCreatesMore(event.target.checked)}
            className="accent-accent"
          />
          Create more
        </label>
        <Button variant="primary" onClick={create} disabled={task.title.trim() === ''}>
          Create issue
        </Button>
      </div>
    </Dialog>
  );
}

function PropertyMenu({ button, ...menu }: { button: ReactNode } & Omit<MenuProps, 'anchor' | 'onClose'>) {
  const [anchor, setAnchor] = useState<Element | null>(null);
  return (
    <>
      <Button className="h-6.5 max-w-52 px-2 font-normal" onClick={(event) => setAnchor(event.currentTarget)}>
        {button}
      </Button>
      {anchor && <Menu anchor={anchor} onClose={() => setAnchor(null)} {...menu} />}
    </>
  );
}
