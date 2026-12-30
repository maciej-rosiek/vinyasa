import type { View, ViewSharing } from '@vinyasa/core';
import { Globe, Layers, Lock, Star, Trash2, UsersRound } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { ProjectMark } from '../pickers/options.tsx';
import { useQuery, useRecord, useReplica } from '../replica/index.ts';
import { byName, useActions } from '../tasks/actions.ts';
import { Button, IconButton } from '../ui/button.tsx';
import { Menu } from '../ui/menu.tsx';
import type { MenuOption } from '../ui/menu.tsx';
import { showToast } from '../ui/toasts.tsx';
import { isDefaultDisplay, parseDisplay } from './display.ts';
import type { Display } from './display.ts';
import { defaultDisplayOf, sourceFrom, sourceKey } from './source.ts';
import type { TaskSource } from './source.ts';
import { Notice, TaskScreen } from './task-screen.tsx';
import { useFocus } from './use-focus.ts';

const SIZE = 14;
const PRIVATE = 'private';

export function SaveAsView({ source, display, label = 'Save as view' }: { source: TaskSource; display: Display; label?: string }) {
  const actions = useActions();
  const [, navigate] = useLocation();
  const [name, setName] = useState<string | null>(null);
  if (name === null) {
    return (
      <Button variant="ghost" onClick={() => setName('')}>
        <Star size={SIZE} /> {label}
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
  return view ? <SavedView key={view.id} view={view} /> : <Notice message="This view does not exist, or it is not shared with you." />;
}

function SavedView({ view }: { view: View }) {
  const actions = useActions();
  const [, navigate] = useLocation();
  const { session } = useReplica();
  const source = useMemo(() => sourceFrom(view.source), [view.source]);
  const saved = useMemo(() => parseDisplay(view.display, defaultDisplayOf(source)), [view.display, source]);
  const [changes, setChanges] = useState<Partial<Display>>({});
  const display = useMemo(() => ({ ...saved, ...changes }), [saved, changes]);
  const isChanged = !isDefaultDisplay(display, saved);
  const isOwn = isOwnView(view, session.userId);
  const isShared = view.sharing !== undefined;
  const projectId = source.kind === 'project' ? source.projectId : null;
  const project = useRecord('project', projectId);
  useFocus(projectId);
  return (
    <TaskScreen
      source={source}
      title={
        project ? (
          <>
            <ProjectMark color={project.color} />
            <Link href={`/project/${project.id}`} className="truncate text-ink-muted hover:text-ink">
              {project.name}
            </Link>
            <span className="text-ink-faint">/</span>
            <span className="truncate">{view.name}</span>
          </>
        ) : (
          view.name
        )
      }
      tabs={projectId !== null && <ViewTabs projectId={projectId} openedId={view.id} />}
      display={display}
      defaultDisplay={saved}
      onDisplay={(change) => setChanges((current) => ({ ...current, ...change }))}
      extra={
        <>
          {isChanged && isShared && <SaveAsView source={source} display={display} label="Save as my copy" />}
          {isChanged && (isOwn || view.sharing === 'editable') && (
            <Button
              onClick={() => {
                actions.saveView({ ...view, display: JSON.stringify(display) });
                setChanges({});
              }}
            >
              {isShared ? 'Save for everyone' : 'Save view'}
            </Button>
          )}
          {isOwn && <ShareButton view={view} isOfProject={projectId !== null} />}
          {isOwn && (
            <IconButton
              label="Delete view"
              onClick={() => {
                actions.deleteView(view);
                navigate(projectId === null ? '/my-issues' : `/project/${projectId}`);
              }}
            >
              <Trash2 size={SIZE} />
            </IconButton>
          )}
        </>
      }
    />
  );
}

function ShareButton({ view, isOfProject }: { view: View; isOfProject: boolean }) {
  const actions = useActions();
  const [anchor, setAnchor] = useState<Element | null>(null);
  const audience = isOfProject ? 'Everyone who sees the project' : 'Everyone in the workspace';
  const choices: (MenuOption & { sharing: ViewSharing | undefined })[] = [
    { id: PRIVATE, label: 'Only me', detail: 'Nobody else sees it', icon: <Lock size={SIZE} />, sharing: undefined },
    { id: 'readable', label: audience, detail: 'Only I can change it', icon: <UsersRound size={SIZE} />, sharing: 'readable' },
    {
      id: 'editable',
      label: `${audience}, and can change it`,
      detail: 'Changes count for all',
      icon: <Globe size={SIZE} />,
      sharing: 'editable',
    },
  ];
  return (
    <>
      <Button variant="ghost" aria-label="Share view" onClick={(event) => setAnchor(event.currentTarget)}>
        {view.sharing === undefined ? <Lock size={SIZE} /> : <UsersRound size={SIZE} />}
        {view.sharing === undefined ? 'Share' : 'Shared'}
      </Button>
      {anchor && (
        <Menu
          anchor={anchor}
          placement="bottom-end"
          placeholder="Who can use this view?"
          options={choices.map(({ sharing: _sharing, ...option }) => ({ ...option, checked: option.id === (view.sharing ?? PRIVATE) }))}
          onChoose={(id) => {
            const choice = choices.find((candidate) => candidate.id === id);
            if (choice && choice.sharing !== view.sharing) {
              actions.saveView({ ...view, sharing: choice.sharing });
              showToast({
                title: choice.sharing === undefined ? `"${view.name}" is private` : `"${view.name}" is shared`,
                detail: choice.detail,
              });
            }
          }}
          onClose={() => setAnchor(null)}
        />
      )}
    </>
  );
}

export function ViewTabs({ projectId, openedId }: { projectId: string; openedId: string | null }) {
  const views = useQuery(
    ['view'],
    (store) => {
      const source = sourceKey({ kind: 'project', projectId });
      return store
        .all('view')
        .filter((view) => view.source === source)
        .toSorted(byName);
    },
    [projectId],
  );
  if (views.length === 0) {
    return null;
  }
  const tabs = [
    { id: null, name: 'All issues', href: `/project/${projectId}` },
    ...views.map(({ id, name }) => ({ id, name, href: `/view/${id}` })),
  ];
  return (
    <nav aria-label="Views of the project" className="flex h-9 shrink-0 items-center gap-1 overflow-x-auto border-b border-line px-3">
      {tabs.map(({ id, name, href }) => (
        <Link
          key={href}
          href={href}
          aria-current={id === openedId ? 'page' : undefined}
          className={`flex h-6 shrink-0 items-center gap-1.5 rounded-full px-2.5 font-medium ${id === openedId ? 'bg-active text-ink' : 'text-ink-muted hover:bg-hover hover:text-ink'}`}
        >
          {id !== null && <Layers size={12} />}
          {name}
        </Link>
      ))}
    </nav>
  );
}

export function isOwnView({ ownerId }: View, userId: string): boolean {
  return ownerId === undefined || ownerId === userId;
}
