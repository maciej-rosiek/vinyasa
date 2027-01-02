import { byName, findTasks, matches } from '@vinyasa/lists';
import {
  Building2,
  CircleUserRound,
  Folder,
  FolderPlus,
  GitPullRequest,
  Inbox,
  Keyboard,
  Layers,
  ListTodo,
  Moon,
  PanelLeft,
  SquarePen,
  Sun,
  Undo2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { useLocation } from 'wouter';
import { ProjectMark } from '../pickers/options.tsx';
import { openPicker } from '../pickers/picker-state.ts';
import { newProjectIsOpen } from '../projects/new-project.tsx';
import { byRelevance } from '../projects/own-projects.ts';
import { useReplica, useStore } from '../replica/index.ts';
import type { FoundTask } from '../replica/index.ts';
import { useActions } from '../tasks/actions.ts';
import { openComposer } from '../tasks/composer-state.ts';
import { targetIds } from '../tasks/targets.ts';
import { Dialog } from '../ui/dialog.tsx';
import { StatusIcon } from '../ui/icons.tsx';
import { SharedValue, useSharedValue } from '../ui/keyed-state.ts';
import { Key } from '../ui/menu.tsx';
import { theme } from '../ui/theme.ts';
import { builtInWorkspacesOf } from '../workspaces/built-in.ts';
import { helpIsOpen } from './help.tsx';
import { sidebarIsOpen } from './screen-header.tsx';

export const commandMenuIsOpen = new SharedValue(false);

const SIZE = 15;
const MAX_TASKS = 30;
const REMOTE_DELAY_MS = 250;

interface Entry {
  id: string;
  section: string;
  label: string;
  icon: ReactNode;
  hint?: string;
  run(): void;
}

export function CommandMenuHost() {
  return useSharedValue(commandMenuIsOpen) ? <CommandMenu /> : null;
}

function CommandMenu() {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const commands = useCommands();
  const found = useFoundTasks(query);
  const projects = useFoundProjects(query);
  const views = useFoundViews(query);
  const close = () => commandMenuIsOpen.set(false);

  const entries = useMemo(
    () => [
      ...commands.filter(({ label }) => matches(label, query)).slice(0, query === '' ? undefined : 5),
      ...views,
      ...projects,
      ...found,
    ],
    [commands, views, projects, found, query],
  );
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  function run(entry: Entry | undefined): void {
    if (entry) {
      close();
      entry.run();
    }
  }

  function onKeyDown(event: KeyboardEvent): void {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step !== 0) {
      event.preventDefault();
      setIndex((current) => (current + step + entries.length) % Math.max(1, entries.length));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      run(entries[index]);
    }
  }

  return (
    <Dialog label="Search and commands" onClose={close} className="w-160">
      <div onKeyDown={onKeyDown}>
        <input
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-label="Search issues and commands"
          placeholder="Search issues, or type a command..."
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setIndex(0);
          }}
          className="h-13 w-full border-b border-line bg-transparent px-5 text-body placeholder:text-ink-faint"
        />
        <div ref={listRef} role="listbox" className="max-h-[50vh] overflow-y-auto p-1.5">
          {entries.length === 0 && <p className="px-3.5 py-3 text-ink-faint">Nothing found</p>}
          {entries.map((entry, position) => (
            <div key={entry.id}>
              {entry.section !== entries[position - 1]?.section && (
                <div className="px-3.5 pt-2.5 pb-1 text-mini font-medium text-ink-faint">{entry.section}</div>
              )}
              <div
                role="option"
                aria-selected={position === index}
                onPointerMove={() => position !== index && setIndex(position)}
                onClick={() => run(entry)}
                className="flex h-10 items-center gap-3 rounded-lg px-3.5 aria-selected:bg-active"
              >
                <span className="flex w-4 shrink-0 justify-center text-ink-muted">{entry.icon}</span>
                <span className="min-w-0 flex-1 truncate">{entry.label}</span>
                {entry.hint !== undefined && <Key>{entry.hint}</Key>}
              </div>
            </div>
          ))}
        </div>
      </div>
    </Dialog>
  );
}

function useCommands(): Entry[] {
  const [, navigate] = useLocation();
  const actions = useActions();
  const { session } = useReplica();
  return useMemo(() => {
    const targets = targetIds();
    const section = 'Commands';
    const go = (id: string, label: string, icon: ReactNode, hint?: string): Entry => ({
      id,
      section,
      label,
      icon,
      hint,
      run: () => navigate(id),
    });
    return [
      ...(targets.length === 0
        ? []
        : [
            {
              id: 'task',
              section,
              label: targets.length === 1 ? 'Change this issue...' : `Change ${targets.length} issues...`,
              icon: <ListTodo size={SIZE} />,
              run: () => openPicker({ kind: 'actions', taskIds: targets, anchor: null }),
            },
          ]),
      { id: 'create', section, label: 'Create new issue', icon: <SquarePen size={SIZE} />, hint: 'C', run: () => openComposer() },
      ...(builtInWorkspacesOf(session).length > 0
        ? [
            {
              id: 'createProject',
              section,
              label: 'Create new project',
              icon: <FolderPlus size={SIZE} />,
              run: () => newProjectIsOpen.set(true),
            },
          ]
        : []),
      go('/inbox', 'Go to inbox', <Inbox size={SIZE} />, 'G I'),
      go('/my-issues', 'Go to my issues', <CircleUserRound size={SIZE} />, 'G M'),
      ...(session.codeHost ? [go('/reviews', 'Go to reviews', <GitPullRequest size={SIZE} />, 'G R')] : []),
      go('/projects', 'Go to projects', <Folder size={SIZE} />, 'G P'),
      go('/all', 'Go to all issues', <ListTodo size={SIZE} />, 'G A'),
      go('/workspaces', 'Go to workspaces', <Building2 size={SIZE} />),
      { id: 'undo', section, label: 'Undo the last change', icon: <Undo2 size={SIZE} />, hint: 'Ctrl Z', run: () => actions.undo() },
      { id: 'light', section, label: 'Use the light theme', icon: <Sun size={SIZE} />, run: () => theme.set('light') },
      { id: 'dark', section, label: 'Use the dark theme', icon: <Moon size={SIZE} />, run: () => theme.set('dark') },
      {
        id: 'sidebar',
        section,
        label: 'Show or hide the sidebar',
        icon: <PanelLeft size={SIZE} />,
        hint: '[',
        run: () => sidebarIsOpen.set(!sidebarIsOpen.value),
      },
      { id: 'help', section, label: 'Keyboard shortcuts', icon: <Keyboard size={SIZE} />, hint: '?', run: () => helpIsOpen.set(true) },
    ];
  }, [navigate, actions, session]);
}

function useFoundViews(query: string): Entry[] {
  const store = useStore();
  const [, navigate] = useLocation();
  return useMemo(
    () =>
      query.trim() === ''
        ? []
        : store
            .all('view')
            .filter(({ name }) => matches(name, query))
            .toSorted(byName)
            .slice(0, 5)
            .map(({ id, name }) => ({
              id: `view/${id}`,
              section: 'Views',
              label: name,
              icon: <Layers size={SIZE} />,
              run: () => navigate(`/view/${id}`),
            })),
    [store, query, navigate],
  );
}

function useFoundProjects(query: string): Entry[] {
  const store = useStore();
  const [, navigate] = useLocation();
  return useMemo(
    () =>
      query.trim() === ''
        ? []
        : store
            .all('project')
            .filter(({ name }) => matches(name, query))
            .toSorted(byRelevance(store))
            .slice(0, 5)
            .map(({ id, name, color }) => ({
              id: `project/${id}`,
              section: 'Projects',
              label: name,
              icon: <ProjectMark color={color} />,
              run: () => navigate(`/project/${id}`),
            })),
    [store, query, navigate],
  );
}

function useFoundTasks(query: string): Entry[] {
  const replica = useReplica();
  const { session, store } = replica;
  const [, navigate] = useLocation();
  const [remote, setRemote] = useState<FoundTask[]>([]);
  useEffect(() => {
    setRemote([]);
    if (query.trim().length < 3) {
      return;
    }
    const cancel = new AbortController();
    const timer = setTimeout(() => {
      replica.search(query, cancel.signal).then(setRemote, () => undefined);
    }, REMOTE_DELAY_MS);
    return () => {
      clearTimeout(timer);
      cancel.abort();
    };
  }, [replica, query]);
  return useMemo(() => {
    const nameOf = (key: string) => session.workspaces.find((workspace) => workspace.key === key)?.name ?? '';
    const local = findTasks(store, query, MAX_TASKS);
    const knownIds = new Set(local.map(({ id }) => id));
    const open = (id: string) => () => navigate(`/issue/${id}`);
    return [
      ...local.map((task) => ({
        id: task.id,
        section: 'Issues',
        label: task.key === null ? task.title : `${task.key}  ${task.title}`,
        icon: <StatusIcon kind={task.statusKind} />,
        run: open(task.id),
      })),
      ...remote
        .filter(({ id }) => !knownIds.has(id))
        .map(({ id, title, workspace }) => ({
          id,
          section: `More from ${nameOf(workspace)}`,
          label: title,
          icon: <StatusIcon kind="backlog" />,
          run: open(id),
        })),
    ];
  }, [store, query, remote, session, navigate]);
}
