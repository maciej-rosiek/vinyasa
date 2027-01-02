import type { View, ViewSharing } from '@vinyasa/core';
import { byName, defaultDisplayOf, isDefaultDisplay, parseDisplay, sourceFrom, sourceKey } from '@vinyasa/lists';
import type { Display, TaskSource } from '@vinyasa/lists';
import { Copy, Ellipsis, Globe, Layers, Link2, Lock, Pencil, Trash2, UsersRound } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { ProjectMark } from '../pickers/options.tsx';
import { useQuery, useRecord, useStore, useWorkspaceOf } from '../replica/index.ts';
import { useActions } from '../tasks/actions.ts';
import { Button, IconButton } from '../ui/button.tsx';
import { copyText } from '../ui/copy.ts';
import { Menu } from '../ui/menu.tsx';
import type { MenuOption } from '../ui/menu.tsx';
import { showToast } from '../ui/toasts.tsx';
import { changeDraft, discardDraft, useDraft } from './drafts.ts';
import { Notice, TaskScreen } from './task-screen.tsx';
import { useFocus } from './use-focus.ts';

const SIZE = 14;
const LINK = 'link';
const PRIVATE = 'private';

export function SaveAsView(props: { source: TaskSource; display: Display; label?: string; onSaved(): void }) {
  const { source, display, label = 'Save as view', onSaved } = props;
  const actions = useActions();
  const [, navigate] = useLocation();
  const [name, setName] = useState<string | null>(null);
  if (name === null) {
    return (
      <Button variant="ghost" onClick={() => setName('')}>
        <Layers size={SIZE} /> {label}
      </Button>
    );
  }
  return (
    <form
      className="flex items-center gap-1"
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
          onSaved();
          navigate(`/view/${id}`);
        }
      }}
    >
      <input
        autoFocus
        aria-label="Name of the view"
        placeholder="Name of the view"
        value={name}
        onChange={(event) => setName(event.target.value)}
        onBlur={() => name === '' && setName(null)}
        onKeyDown={(event) => event.key === 'Escape' && setName(null)}
        className="h-7 w-52 rounded-md border border-line-strong bg-raised px-2"
      />
      <Button type="submit" variant="primary" disabled={name.trim() === ''}>
        Save
      </Button>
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
  const { userIds } = useStore();
  const source = useMemo(() => sourceFrom(view.source), [view.source]);
  const saved = useMemo(() => parseDisplay(view.display, defaultDisplayOf(source)), [view.display, source]);
  const draft = useDraft(view.id);
  const display = useMemo(() => (draft ? parseDisplay(JSON.stringify({ ...saved, ...draft }), saved) : saved), [saved, draft]);
  const [isRenaming, setRenaming] = useState(false);
  const isChanged = !isDefaultDisplay(display, saved);
  const isOwn = isOwnView(view, userIds);
  const isShared = view.sharing !== undefined;
  const canChange = isOwn || view.sharing === 'editable';
  const discard = () => discardDraft(view.id);
  const name = <ViewName view={view} canRename={canChange} isRenaming={isRenaming} onRenaming={setRenaming} />;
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
            {name}
          </>
        ) : (
          name
        )
      }
      tabs={projectId !== null && <ViewTabs projectId={projectId} openedId={view.id} />}
      display={display}
      defaultDisplay={saved}
      onDisplay={(change) => changeDraft(view.id, change)}
      onReset={discard}
      extra={
        <>
          {isChanged && (
            <Button variant="ghost" onClick={discard}>
              Discard
            </Button>
          )}
          {isChanged && isShared && <SaveAsView source={source} display={display} label="Save as my copy" onSaved={discard} />}
          {isChanged && canChange && (
            <Button
              onClick={() => {
                actions.saveView({ ...view, display: JSON.stringify(display) });
                discard();
                showToast({
                  title: isShared ? `"${view.name}" is saved for everyone` : `"${view.name}" is saved`,
                  action: { label: 'Undo', run: () => actions.undo() },
                });
              }}
            >
              {isShared ? 'Save for everyone' : 'Save view'}
            </Button>
          )}
          {isOwn && <ShareButton view={view} isOfProject={projectId !== null} />}
          <ViewMenu
            canRename={canChange}
            canDelete={isOwn}
            onRename={() => setRenaming(true)}
            onDuplicate={() => {
              const id = crypto.randomUUID();
              const createdAt = new Date().toISOString();
              actions.saveView({ id, name: `${view.name} copy`, source: view.source, display: JSON.stringify(display), createdAt });
              navigate(`/view/${id}`);
            }}
            onDelete={() => {
              actions.deleteView(view);
              navigate(projectId === null ? '/my-issues' : `/project/${projectId}`);
            }}
          />
        </>
      }
    />
  );
}

function ViewName(props: { view: View; canRename: boolean; isRenaming: boolean; onRenaming(isRenaming: boolean): void }) {
  const { view, canRename, isRenaming, onRenaming } = props;
  const actions = useActions();
  if (!isRenaming) {
    return canRename ? (
      <button
        type="button"
        title="Rename the view"
        onClick={() => onRenaming(true)}
        className="-mx-1 min-w-0 truncate rounded px-1 hover:bg-active"
      >
        {view.name}
      </button>
    ) : (
      <span className="truncate">{view.name}</span>
    );
  }
  return (
    <input
      autoFocus
      aria-label="New name of the view"
      defaultValue={view.name}
      onFocus={(event) => event.target.select()}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          event.currentTarget.value = view.name;
        }
        if (event.key === 'Escape' || event.key === 'Enter') {
          event.currentTarget.blur();
        }
      }}
      onBlur={(event) => {
        const name = event.target.value.trim();
        if (name !== '' && name !== view.name) {
          actions.saveView({ ...view, name });
        }
        onRenaming(false);
      }}
      className="h-7 w-64 min-w-0 rounded-md border border-line-strong bg-raised px-2"
    />
  );
}

function ViewMenu(props: { canRename: boolean; canDelete: boolean; onRename(): void; onDuplicate(): void; onDelete(): void }) {
  const { canRename, canDelete, onRename, onDuplicate, onDelete } = props;
  const [anchor, setAnchor] = useState<Element | null>(null);
  const entries = [
    { id: 'rename', label: 'Rename', icon: <Pencil size={SIZE} />, isPossible: canRename, run: onRename },
    { id: 'duplicate', label: 'Duplicate', icon: <Copy size={SIZE} />, isPossible: true, run: onDuplicate },
    { id: 'delete', label: 'Delete', icon: <Trash2 size={SIZE} />, isPossible: canDelete, run: onDelete, separated: true },
  ].filter(({ isPossible }) => isPossible);
  return (
    <>
      <IconButton
        label="More for this view"
        data-popover={anchor ? '' : undefined}
        onClick={(event) => setAnchor(anchor ? null : event.currentTarget)}
      >
        <Ellipsis size={15} />
      </IconButton>
      {anchor && (
        <Menu
          isPlain
          anchor={anchor}
          placement="bottom-end"
          placeholder="View"
          options={entries.map(({ isPossible: _isPossible, run: _run, ...option }) => option)}
          onChoose={(id) => entries.find((entry) => entry.id === id)?.run()}
          onClose={() => setAnchor(null)}
        />
      )}
    </>
  );
}

function ShareButton({ view, isOfProject }: { view: View; isOfProject: boolean }) {
  const actions = useActions();
  const [anchor, setAnchor] = useState<Element | null>(null);
  const workspace = useWorkspaceOf('view', view.id);
  const audience = isOfProject ? 'Everyone who sees the project' : `Everyone in ${workspace?.name ?? 'the workspace'}`;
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
          isPlain
          placeholder="Who can use this view?"
          options={[
            ...choices.map(({ sharing: _sharing, ...option }) => ({ ...option, checked: option.id === (view.sharing ?? PRIVATE) })),
            ...(view.sharing === undefined ? [] : [{ id: LINK, label: 'Copy link', icon: <Link2 size={SIZE} />, separated: true }]),
          ]}
          onChoose={(id) => {
            if (id === LINK) {
              copyText(`${window.location.origin}/view/${view.id}`, 'Link copied');
              return;
            }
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
  const active = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    active.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [openedId, views.length]);
  if (views.length === 0) {
    return null;
  }
  const tabs = [
    { id: null, name: 'All issues', href: `/project/${projectId}` },
    ...views.map(({ id, name }) => ({ id, name, href: `/view/${id}` })),
  ];
  return (
    <nav
      aria-label="Views of the project"
      className="flex h-9 shrink-0 scroll-px-8 items-center gap-1 overflow-x-auto border-b border-line px-3 [scrollbar-width:none]"
    >
      {tabs.map(({ id, name, href }) => (
        <Link
          key={href}
          ref={id === openedId ? active : undefined}
          href={href}
          title={name}
          aria-current={id === openedId ? 'page' : undefined}
          className={`flex h-6 shrink-0 items-center gap-1.5 rounded-full px-2.5 font-medium ${id === openedId ? 'bg-active text-ink' : 'text-ink-muted hover:bg-hover hover:text-ink'}`}
        >
          {id !== null && <Layers size={12} className="shrink-0" />}
          <span className="max-w-44 truncate">{name}</span>
        </Link>
      ))}
    </nav>
  );
}

export function isOwnView({ ownerId }: View, userIds: ReadonlySet<string>): boolean {
  return ownerId === undefined || userIds.has(ownerId);
}
