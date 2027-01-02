import { PROJECT_COLORS } from '@vinyasa/core';
import { Lock } from 'lucide-react';
import { useState } from 'react';
import type { SubmitEvent } from 'react';
import { useLocation } from 'wouter';
import { useReplica } from '../replica/index.ts';
import { useActions } from '../tasks/actions.ts';
import { Button } from '../ui/button.tsx';
import { ColorChoice } from '../ui/color-choice.tsx';
import { Dialog } from '../ui/dialog.tsx';
import { SharedValue, useSharedValue } from '../ui/keyed-state.ts';
import { Select } from '../ui/select.tsx';
import { builtInWorkspacesOf } from '../workspaces/built-in.ts';

export const newProjectIsOpen = new SharedValue(false);

export function NewProjectHost() {
  return useSharedValue(newProjectIsOpen) ? <NewProject /> : null;
}

function NewProject() {
  const actions = useActions();
  const { session, store } = useReplica();
  const [, navigate] = useLocation();
  const workspaces = builtInWorkspacesOf(session);
  const [workspace, setWorkspace] = useState(workspaces[0]?.key ?? '');
  const [name, setName] = useState('');
  const [color, setColor] = useState<string>(
    () => PROJECT_COLORS[store.all('project').length % PROJECT_COLORS.length] ?? PROJECT_COLORS[0],
  );
  const [isPrivate, setPrivate] = useState(false);
  const close = () => newProjectIsOpen.set(false);
  const create = (event: SubmitEvent) => {
    event.preventDefault();
    if (name.trim() !== '' && workspace !== '') {
      const id = actions.createProject(workspace, { name: name.trim(), color, isPrivate });
      close();
      navigate(`/project/${id}`);
    }
  };
  return (
    <Dialog label="New project" onClose={close} hasCloseButton className="w-[30rem]">
      <form onSubmit={create}>
        <div className="flex items-center gap-2 px-4 pt-4 text-ink-muted">
          New project
          {workspaces.length > 1 && (
            <Select
              label="Workspace"
              value={workspace}
              choices={workspaces.map(({ key, name: label }) => ({ value: key, label }))}
              onChange={setWorkspace}
            />
          )}
        </div>
        <div className="flex items-center gap-1 px-3 py-3">
          <ColorChoice label="Color of the project" value={color} onChange={setColor} />
          <input
            autoFocus
            aria-label="Name of the project"
            placeholder="Project name"
            maxLength={200}
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="min-w-0 flex-1 bg-transparent text-lg font-semibold placeholder:text-ink-faint"
          />
        </div>
        <div className="flex items-center gap-3 border-t border-line px-4 py-3">
          <label className="flex flex-1 items-center gap-2 text-ink-muted">
            <input type="checkbox" checked={isPrivate} onChange={(event) => setPrivate(event.target.checked)} className="accent-accent" />
            <Lock size={13} /> Only its members see it
          </label>
          <Button type="submit" variant="primary" disabled={name.trim() === ''}>
            Create project
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
