import type { Project } from '@vinyasa/core';
import { STATUS_KIND_LABEL } from '@vinyasa/lists';
import { ExternalLink } from 'lucide-react';
import { useWorkspaceOf } from '../replica/index.ts';
import { useActions } from '../tasks/actions.ts';
import { Dialog } from '../ui/dialog.tsx';
import { StatusIcon } from '../ui/icons.tsx';
import { isBuiltIn } from '../workspaces/built-in.ts';
import { BuiltInProjectSettings } from './built-in-project-settings.tsx';

export function ProjectSettings({ project, onClose }: { project: Project; onClose(): void }) {
  const actions = useActions();
  const workspace = useWorkspaceOf('project', project.id);
  if (workspace && isBuiltIn(workspace)) {
    return (
      <Dialog label="Project settings" onClose={onClose} hasCloseButton className="w-[36rem]">
        <BuiltInProjectSettings project={project} workspace={workspace} onClose={onClose} />
      </Dialog>
    );
  }
  return (
    <Dialog label="Project settings" onClose={onClose} hasCloseButton className="w-[34rem]">
      <div className="max-h-[76vh] overflow-y-auto p-6">
        <h2 className="text-body font-semibold">{project.name}</h2>
        <p className="mt-1 text-ink-muted">
          How this project from {workspace?.provider.name} is shown here. These choices apply to everybody.
        </p>
        <div className="mt-5 flex flex-col gap-4">
          {project.settings.map(({ key, label, help, value, choices }) => (
            <label key={key} className="flex items-center justify-between gap-6">
              <span>
                <span className="block font-medium">{label}</span>
                <span className="block text-ink-faint">{help}</span>
              </span>
              <select
                aria-label={label}
                value={value}
                onChange={(event) => actions.changeProjectSetting(project.id, key, event.target.value)}
                className="h-8 w-44 shrink-0 rounded-md border border-line-strong bg-raised px-2"
              >
                {choices.map((choice) => (
                  <option key={choice.value} value={choice.value}>
                    {choice.label}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
        <h3 className="mt-6 mb-2 font-medium">Workflow</h3>
        <ul className="flex flex-col gap-1.5">
          {project.statuses.map(({ id, name, kind }) => (
            <li key={id} className="flex items-center gap-2.5">
              <StatusIcon kind={kind} />
              <span className="flex-1">{name}</span>
              <span className="text-ink-faint">{STATUS_KIND_LABEL[kind]}</span>
            </li>
          ))}
        </ul>
        <a href={project.url} target="_blank" rel="noreferrer" className="mt-6 inline-flex items-center gap-1.5 text-accent">
          <ExternalLink size={13} /> Open in {workspace?.provider.name}
        </a>
      </div>
    </Dialog>
  );
}
