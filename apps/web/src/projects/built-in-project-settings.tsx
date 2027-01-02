import { PROJECT_HEALTHS, STATUS_KINDS } from '@vinyasa/core';
import type { OpenWorkspace, Project, Status } from '@vinyasa/core';
import { STATUS_KIND_LABEL, byName } from '@vinyasa/lists';
import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { useLocation } from 'wouter';
import { useQuery, useStore } from '../replica/index.ts';
import { useActions } from '../tasks/actions.ts';
import { Avatar } from '../ui/avatar.tsx';
import { Button, IconButton } from '../ui/button.tsx';
import { ColorChoice } from '../ui/color-choice.tsx';
import { ConfirmButton } from '../ui/confirm-button.tsx';
import { StatusIcon } from '../ui/icons.tsx';
import { Menu } from '../ui/menu.tsx';
import { Select } from '../ui/select.tsx';
import { SavedField } from '../ui/text-field.tsx';
import { managesWorkspace } from '../workspaces/built-in.ts';
import { HEALTH } from './health.ts';

const NO_HEALTH = 'none';

export function BuiltInProjectSettings({ project, workspace, onClose }: { project: Project; workspace: OpenWorkspace; onClose(): void }) {
  const actions = useActions();
  const store = useStore();
  const [, navigate] = useLocation();
  const isManager = project.ownerId === workspace.userId || managesWorkspace(workspace);
  const people = useQuery(['user'], (records) => records.allIn(workspace.key, 'user').toSorted(byName), [workspace.key]);
  const change = (changes: Parameters<typeof actions.updateProject>[1]) => actions.updateProject(project.id, changes);
  const taskCount = store.tasksIn(project.id).length;
  return (
    <div className="max-h-[76vh] overflow-y-auto p-6">
      <div className="mr-8 flex items-center gap-1">
        <ColorChoice label="Color of the project" value={project.color} onChange={(color) => change({ color })} />
        <SavedField
          label="Name of the project"
          value={project.name}
          className="flex-1 text-body font-semibold"
          onSave={(name) => change({ name })}
        />
      </div>
      <div className="mt-5 flex flex-col gap-2">
        <Row title="Lead">
          <Select
            label="Lead"
            value={project.ownerId ?? ''}
            choices={people.map((user) => ({ value: user.id, label: user.name, icon: <Avatar user={user} /> }))}
            onChange={(ownerId) => isManager && change({ ownerId })}
          />
        </Row>
        <Row title="Health">
          <Select
            label="Health"
            value={project.health ?? NO_HEALTH}
            choices={[
              { value: NO_HEALTH, label: 'No updates' },
              ...PROJECT_HEALTHS.map((health) => ({ value: health, label: HEALTH[health].label })),
            ]}
            onChange={(value) => change({ health: PROJECT_HEALTHS.find((health) => health === value) ?? null })}
          />
        </Row>
        <Row title="Start date">
          <SavedField
            isOptional
            type="date"
            label="Start date"
            value={project.startOn ?? ''}
            onSave={(day) => change({ startOn: day === '' ? null : day })}
          />
        </Row>
        <Row title="Target date">
          <SavedField
            isOptional
            type="date"
            label="Target date"
            value={project.dueOn ?? ''}
            onSave={(day) => change({ dueOn: day === '' ? null : day })}
          />
        </Row>
        <label className="flex min-h-8 items-center justify-between gap-6">
          <span>
            <span className="block font-medium">Private</span>
            <span className="block text-ink-faint">
              {project.isPrivate === true ? 'Only the members below see it.' : `Everybody in ${workspace.name} sees it.`}
            </span>
          </span>
          <input
            type="checkbox"
            checked={project.isPrivate === true}
            disabled={!isManager}
            onChange={(event) => change({ isPrivate: event.target.checked })}
            className="accent-accent"
          />
        </label>
      </div>
      <Members project={project} workspace={workspace} isManager={isManager} />
      <Workflow project={project} onChange={(statuses) => change({ statuses })} />
      {isManager && (
        <div className="mt-6 border-t border-line pt-4">
          <ConfirmButton
            label="Delete project"
            question={taskCount === 0 ? 'Delete this project?' : 'Delete it with the issues that are only in this project?'}
            onConfirm={() => {
              onClose();
              navigate('/projects');
              actions.deleteProject(project.id);
            }}
          />
        </div>
      )}
    </div>
  );
}

function Row({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex min-h-8 items-center justify-between gap-6">
      <span className="font-medium">{title}</span>
      {children}
    </div>
  );
}

function Members({ project, workspace, isManager }: { project: Project; workspace: OpenWorkspace; isManager: boolean }) {
  const actions = useActions();
  const [anchor, setAnchor] = useState<Element | null>(null);
  const people = useQuery(['user'], (store) => store.allIn(workspace.key, 'user').toSorted(byName), [workspace.key]);
  const members = people.filter(({ id }) => project.memberIds.includes(id));
  const others = people.filter(({ id }) => !project.memberIds.includes(id));
  return (
    <>
      <h3 className="mt-6 mb-2 font-medium">Members</h3>
      <ul aria-label="Members" className="flex flex-col">
        {members.map((user) => (
          <li key={user.id} className="flex h-8 items-center gap-2.5">
            <Avatar user={user} />
            <span className="min-w-0 flex-1 truncate">{user.name}</span>
            {user.id === project.ownerId ? (
              <span className="text-ink-faint">Lead</span>
            ) : (
              (isManager || user.id === workspace.userId) && (
                <IconButton label={`Take ${user.name} out`} onClick={() => actions.setProjectMember(project.id, user.id, false)}>
                  <X size={13} />
                </IconButton>
              )
            )}
          </li>
        ))}
      </ul>
      {others.length > 0 && (
        <Button variant="ghost" className="-ml-2" onClick={(event) => setAnchor(event.currentTarget)}>
          <Plus size={13} /> Add a member
        </Button>
      )}
      {anchor && (
        <Menu
          anchor={anchor}
          placeholder="Add a member..."
          options={others.map((user) => ({ id: user.id, label: user.name, icon: <Avatar user={user} />, keywords: user.email ?? '' }))}
          onChoose={(userId) => actions.setProjectMember(project.id, userId, true)}
          onClose={() => setAnchor(null)}
        />
      )}
    </>
  );
}

function Workflow({ project: { id: projectId, statuses }, onChange }: { project: Project; onChange(statuses: Status[]): void }) {
  const replace = (changed: Status) => onChange(statuses.map((status) => (status.id === changed.id ? changed : status)));
  const swap = (index: number) => {
    const [above, below] = statuses.slice(index, index + 2);
    if (above && below) {
      onChange(statuses.with(index, below).with(index + 1, above));
    }
  };
  return (
    <>
      <h3 className="mt-6 mb-2 font-medium">Workflow</h3>
      <ul aria-label="Workflow" className="flex flex-col gap-1">
        {statuses.map((status, index) => (
          <li key={status.id} className="flex items-center gap-2">
            <StatusIcon kind={status.kind} />
            <SavedField
              label={`Name of ${status.name}`}
              value={status.name}
              className="flex-1"
              onSave={(name) => replace({ ...status, name })}
            />
            <span className="flex w-30 shrink-0">
              <Select
                label={`Kind of ${status.name}`}
                value={status.kind}
                choices={STATUS_KINDS.map((kind) => ({ value: kind, label: STATUS_KIND_LABEL[kind], icon: <StatusIcon kind={kind} /> }))}
                onChange={(kind) => replace({ ...status, kind })}
              />
            </span>
            <IconButton label={`Move ${status.name} up`} disabled={index === 0} onClick={() => swap(index - 1)}>
              <ArrowUp size={13} />
            </IconButton>
            <IconButton label={`Move ${status.name} down`} disabled={index === statuses.length - 1} onClick={() => swap(index)}>
              <ArrowDown size={13} />
            </IconButton>
            <IconButton
              label={`Remove ${status.name}`}
              title="Its issues move to a status of the same kind"
              disabled={statuses.length === 1}
              onClick={() => onChange(statuses.filter(({ id }) => id !== status.id))}
            >
              <X size={13} />
            </IconButton>
          </li>
        ))}
      </ul>
      <Button
        variant="ghost"
        className="mt-1 -ml-2"
        onClick={() => onChange([...statuses, { id: `${projectId}/${crypto.randomUUID()}`, name: 'New status', kind: 'started' }])}
      >
        <Plus size={13} /> Add a status
      </Button>
    </>
  );
}
