import type { View } from '@vinyasa/core';
import { Settings2, Star, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'wouter';
import { ProjectMark } from '../pickers/options.tsx';
import { FavoriteButton } from '../projects/favorite-button.tsx';
import { ProjectSettings } from '../projects/project-settings.tsx';
import { useRecord, useReplica } from '../replica/index.ts';
import { useActions } from '../tasks/actions.ts';
import { Button, IconButton } from '../ui/button.tsx';
import { useShortcuts } from '../ui/shortcuts.ts';
import { parseDisplay } from './display.ts';
import type { Display } from './display.ts';
import { defaultDisplayOf, sourceFrom, sourceKey } from './source.ts';
import type { PersonalTab, TaskSource } from './source.ts';
import { Notice, TaskScreen } from './task-screen.tsx';
import { useDisplay } from './use-display.ts';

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
            {team && <span className="truncate font-normal text-ink-muted">{team.name}</span>}
            {team && <span className="text-ink-faint">/</span>}
            <ProjectMark color={project.color} />
            <span className="truncate">{project.name}</span>
            <FavoriteButton projectId={projectId} />
          </>
        }
        extra={
          <IconButton label="Project settings" onClick={() => setConfiguring(true)}>
            <Settings2 size={15} />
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
      display={display}
      defaultDisplay={fallback}
      onDisplay={setDisplay}
      extra={
        <>
          {display.filters.length > 0 && <SaveAsView source={source} display={display} />}
          {extra}
        </>
      }
    />
  );
}

function SaveAsView({ source, display }: { source: TaskSource; display: Display }) {
  const actions = useActions();
  const [, navigate] = useLocation();
  const [name, setName] = useState<string | null>(null);
  if (name === null) {
    return (
      <Button variant="ghost" onClick={() => setName('')}>
        <Star size={14} /> Save as view
      </Button>
    );
  }
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim() !== '') {
          const id = crypto.randomUUID();
          actions.saveView({
            id,
            name: name.trim(),
            source: sourceKey(source),
            display: JSON.stringify(display),
            createdAt: new Date().toISOString(),
          });
          navigate(`/view/${id}`);
        }
      }}
    >
      <input
        autoFocus
        aria-label="Name of the view"
        placeholder="Name of the view, then Enter"
        value={name}
        onChange={(event) => setName(event.target.value)}
        onBlur={() => setName(null)}
        onKeyDown={(event) => event.key === 'Escape' && setName(null)}
        className="h-7 w-52 rounded-md border border-line-strong bg-raised px-2"
      />
    </form>
  );
}

export function ViewPage({ viewId }: { viewId: string }) {
  const view = useRecord('view', viewId);
  return view ? <SavedView key={view.id} view={view} /> : <Notice message="This view does not exist." />;
}

function SavedView({ view }: { view: View }) {
  const actions = useActions();
  const [, navigate] = useLocation();
  const source = useMemo(() => sourceFrom(view.source), [view.source]);
  const saved = useMemo(() => parseDisplay(view.display, defaultDisplayOf(source)), [view.display, source]);
  const [display, setDisplay] = useState(saved);
  const isChanged = JSON.stringify(display) !== JSON.stringify(saved);
  useFocus(source.kind === 'project' ? source.projectId : null);
  return (
    <TaskScreen
      source={source}
      title={view.name}
      display={display}
      defaultDisplay={saved}
      onDisplay={(change) => setDisplay((current) => ({ ...current, ...change }))}
      extra={
        <>
          {isChanged && <Button onClick={() => actions.saveView({ ...view, display: JSON.stringify(display) })}>Save view</Button>}
          <IconButton
            label="Delete view"
            onClick={() => {
              actions.deleteView(view);
              navigate('/my-issues');
            }}
          >
            <Trash2 size={14} />
          </IconButton>
        </>
      }
    />
  );
}

export function useFocus(projectId: string | null): void {
  const replica = useReplica();
  useEffect(() => {
    if (projectId !== null) {
      replica.focus([projectId]);
      return () => replica.focus([]);
    }
  }, [replica, projectId]);
}
