import { Settings } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useLocation } from 'wouter';
import { ProjectMark } from '../pickers/options.tsx';
import { FavoriteButton } from '../projects/favorite-button.tsx';
import { ProjectSettings } from '../projects/project-settings.tsx';
import { useRecord } from '../replica/index.ts';
import { useActions } from '../tasks/actions.ts';
import { Button, IconButton } from '../ui/button.tsx';
import { useShortcuts } from '../ui/shortcuts.ts';
import { isDefaultDisplay } from './display.ts';
import { defaultDisplayOf, sourceKey } from './source.ts';
import type { PersonalTab, TaskSource } from './source.ts';
import { Notice, TaskScreen } from './task-screen.tsx';
import { useDisplay } from './use-display.ts';
import { useFocus } from './use-focus.ts';
import { SaveAsView, ViewTabs } from './views.tsx';

const TABS: [PersonalTab, string][] = [
  ['assigned', 'Assigned'],
  ['created', 'Created'],
  ['subscribed', 'Subscribed'],
];

export function MyIssuesPage({ tab }: { tab: PersonalTab }) {
  const source = useMemo((): TaskSource => ({ kind: 'mine', tab }), [tab]);
  const [, navigate] = useLocation();
  return (
    <SourceScreen
      source={source}
      title={
        <>
          <span>My issues</span>
          <span className="ml-2 flex gap-1" role="tablist">
            {TABS.map(([value, label]) => (
              <Button
                key={value}
                variant="ghost"
                role="tab"
                aria-selected={value === tab}
                aria-pressed={value === tab}
                className="h-6 rounded-full px-2.5"
                onClick={() => navigate(`/my-issues/${value}`)}
              >
                {label}
              </Button>
            ))}
          </span>
        </>
      }
    />
  );
}

export function AllIssuesPage() {
  const source = useMemo((): TaskSource => ({ kind: 'all' }), []);
  return <SourceScreen source={source} title="All issues" />;
}

export function ProjectPage({ projectId }: { projectId: string }) {
  const project = useRecord('project', projectId);
  const team = useRecord('team', project?.teamId ?? null);
  const [isConfiguring, setConfiguring] = useState(false);
  const source = useMemo((): TaskSource => ({ kind: 'project', projectId }), [projectId]);
  const actions = useActions();
  useFocus(projectId);
  useShortcuts({ 'shift+f': () => actions.toggleFavorite(projectId) });
  if (!project) {
    return <Notice message="This project does not exist, or you have no access to it." />;
  }
  return (
    <>
      <SourceScreen
        source={source}
        title={
          <>
            <ProjectMark color={project.color} />
            <span className="truncate">{project.name}</span>
            <FavoriteButton projectId={projectId} />
            {team && <span className="truncate font-normal text-ink-faint max-md:hidden">{team.name}</span>}
          </>
        }
        extra={
          <IconButton label="Project settings" onClick={() => setConfiguring(true)}>
            <Settings size={15} />
          </IconButton>
        }
      />
      {isConfiguring && <ProjectSettings project={project} onClose={() => setConfiguring(false)} />}
    </>
  );
}

function SourceScreen({ source, title, extra }: { source: TaskSource; title: React.ReactNode; extra?: React.ReactNode }) {
  const fallback = defaultDisplayOf(source);
  const [display, setDisplay] = useDisplay(sourceKey(source), fallback);
  return (
    <TaskScreen
      key={sourceKey(source)}
      source={source}
      title={title}
      tabs={source.kind === 'project' && <ViewTabs projectId={source.projectId} openedId={null} />}
      display={display}
      defaultDisplay={fallback}
      onDisplay={setDisplay}
      onReset={() => setDisplay(fallback)}
      extra={
        <>
          {!isDefaultDisplay(display, fallback) && <SaveAsView source={source} display={display} onSaved={() => setDisplay(fallback)} />}
          {extra}
        </>
      }
    />
  );
}
