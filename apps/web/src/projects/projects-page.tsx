import { isClosed } from '@vinyasa/core';
import type { Project, ProjectHealth, Team } from '@vinyasa/core';
import { Search } from 'lucide-react';
import { Fragment, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { useLocation } from 'wouter';
import { ProjectMark } from '../pickers/options.tsx';
import { useQuery, useRecord, useReplica } from '../replica/index.ts';
import { OpenInProviderOnHover } from '../shell/open-in-provider.tsx';
import { ScreenHeader } from '../shell/screen-header.tsx';
import { byName } from '../tasks/actions.ts';
import { Avatar } from '../ui/avatar.tsx';
import { Button } from '../ui/button.tsx';
import { dayLabel } from '../ui/dates.ts';
import { SharedValue, useSharedValue } from '../ui/keyed-state.ts';
import { matches } from '../ui/menu.tsx';
import { useScrollMemory } from '../ui/scroll-memory.ts';
import { FavoriteButton } from './favorite-button.tsx';
import { favoriteProjectIds, isOwn } from './own-projects.ts';

const HEALTH: Record<ProjectHealth, { label: string; color: string }> = {
  onTrack: { label: 'On track', color: '#4aa564' },
  atRisk: { label: 'At risk', color: '#d9a22b' },
  offTrack: { label: 'Off track', color: '#d9534f' },
  onHold: { label: 'On hold', color: '#6f8fc9' },
  complete: { label: 'Complete', color: '#5b62d6' },
};

export type ProjectTab = 'all' | 'mine' | 'favorites';

const TABS: [ProjectTab, string][] = [
  ['all', 'All'],
  ['mine', 'Mine'],
  ['favorites', 'Favorites'],
];

const projectQuery = new SharedValue('');

interface ProjectEntry {
  project: Project;
  team: Team | undefined;
  total: number;
  done: number;
}

export function ProjectsPage({ tab }: { tab: ProjectTab }) {
  const [, navigate] = useLocation();
  const query = useSharedValue(projectQuery);
  const entries = useProjectEntries(tab, query);
  const [highlighted, setHighlighted] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const hasMoved = useRef(false);
  useScrollMemory(listRef, `projects/${tab}`);
  useEffect(() => setHighlighted(0), [tab, query]);
  useEffect(() => {
    if (hasMoved.current) {
      listRef.current?.querySelector('[data-highlighted=true]')?.scrollIntoView({ block: 'nearest' });
    }
  }, [highlighted]);

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    const entry = entries[highlighted];
    if (step !== 0) {
      event.preventDefault();
      hasMoved.current = true;
      setHighlighted(Math.max(0, Math.min(entries.length - 1, highlighted + step)));
    } else if (event.key === 'Enter' && entry) {
      event.preventDefault();
      navigate(`/project/${entry.project.id}`);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      projectQuery.set('');
      event.currentTarget.blur();
    }
  }

  return (
    <>
      <ScreenHeader
        title={
          <>
            <span>Projects</span>
            <span className="ml-2 flex gap-1" role="tablist">
              {TABS.map(([value, label]) => (
                <Button
                  key={value}
                  variant="ghost"
                  role="tab"
                  aria-selected={value === tab}
                  aria-pressed={value === tab}
                  className="h-6 rounded-full px-2.5"
                  onClick={() => navigate(value === 'all' ? '/projects' : `/projects/${value}`)}
                >
                  {label}
                </Button>
              ))}
            </span>
          </>
        }
      />
      <label className="flex h-11 shrink-0 items-center gap-2.5 border-b border-line px-5 text-ink-faint">
        <Search size={15} className="shrink-0" />
        <input
          autoFocus
          aria-label="Search projects"
          placeholder="Search by project, team or lead..."
          value={query}
          onChange={(event) => projectQuery.set(event.target.value)}
          onKeyDown={onKeyDown}
          className="h-full min-w-0 flex-1 bg-transparent text-ink placeholder:text-ink-faint"
        />
        <span className="text-mini tabular-nums">{entries.length}</span>
      </label>
      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto">
        <div className="sticky top-0 z-10 flex h-9 items-center gap-4 border-b border-line bg-panel pr-10 pl-5 text-mini text-ink-faint">
          <span className="flex-1">Name</span>
          <span className="w-28 max-lg:hidden">Health</span>
          <span className="w-10">Lead</span>
          <span className="w-24 max-md:hidden">Target date</span>
          <span className="w-28 max-md:hidden">Progress</span>
        </div>
        {entries.length === 0 && <p className="px-5 py-6 text-ink-faint">{emptyMessage(tab, query)}</p>}
        {entries.map((entry, index) => (
          <Fragment key={entry.project.id}>
            {(index === 0 || entry.team?.id !== entries[index - 1]?.team?.id) && (
              <h2 className="flex h-9 items-center bg-hover px-5 font-medium text-ink-muted">{entry.team?.name ?? 'Other projects'}</h2>
            )}
            <ProjectRow {...entry} isHighlighted={index === highlighted && query !== ''} />
          </Fragment>
        ))}
      </div>
    </>
  );
}

function emptyMessage(tab: ProjectTab, query: string): string {
  if (query !== '') {
    return 'No project matches.';
  }
  return tab === 'favorites' ? 'Star a project to keep it here and in the sidebar.' : 'There are no projects here.';
}

function useProjectEntries(tab: ProjectTab, query: string): ProjectEntry[] {
  const { session } = useReplica();
  const visible = useQuery(
    ['project', 'team', 'user', 'favorite'],
    (store) => {
      const favoriteIds = favoriteProjectIds(store);
      return store
        .all('project')
        .filter((project) => tab === 'all' || (tab === 'mine' ? isOwn(project, session.userId) : favoriteIds.has(project.id)))
        .map((project) => ({ project, team: store.get('team', project.teamId ?? '') }))
        .filter(({ project, team }) =>
          matches(`${project.name} ${team?.name ?? ''} ${store.get('user', project.ownerId ?? '')?.name ?? ''}`, query),
        )
        .toSorted(byTeamThenName);
    },
    [tab, query, session.userId],
  );
  return useQuery(
    ['task'],
    (store) =>
      visible.map((entry) => {
        const tasks = store.tasksIn(entry.project.id);
        return { ...entry, total: tasks.length, done: tasks.filter(({ statusKind }) => isClosed(statusKind)).length };
      }),
    [visible],
  );
}

function byTeamThenName(left: Pick<ProjectEntry, 'project' | 'team'>, right: Pick<ProjectEntry, 'project' | 'team'>): number {
  if (left.team?.id === right.team?.id) {
    return byName(left.project, right.project);
  }
  if (!left.team || !right.team) {
    return left.team ? -1 : 1;
  }
  return byName(left.team, right.team) || left.team.id.localeCompare(right.team.id);
}

function ProjectRow({ project, total, done, isHighlighted }: ProjectEntry & { isHighlighted: boolean }) {
  const [, navigate] = useLocation();
  const owner = useRecord('user', project.ownerId);
  const health = project.health === null ? null : HEALTH[project.health];
  const percent = total === 0 ? 0 : Math.round((done / total) * 100);
  const open = () => navigate(`/project/${project.id}`);
  return (
    <div
      role="link"
      aria-label={project.name}
      tabIndex={0}
      data-highlighted={isHighlighted}
      onClick={open}
      onKeyDown={(event) => event.key === 'Enter' && event.target === event.currentTarget && open()}
      className="group relative flex h-12 items-center gap-4 border-b border-line/60 pr-10 pl-5 [contain-intrinsic-size:auto_48px] [content-visibility:auto] hover:bg-hover data-[highlighted=true]:bg-active"
    >
      <span className="flex min-w-0 flex-1 items-center gap-2.5">
        <ProjectMark color={project.color} size={16} />
        <span className="truncate font-medium">{project.name}</span>
        <FavoriteButton projectId={project.id} className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100" />
      </span>
      <span className="flex w-28 items-center gap-2 text-ink-muted max-lg:hidden">
        <span className="size-2 rounded-full" style={{ background: health?.color ?? 'var(--line-strong)' }} />
        {health?.label ?? 'No updates'}
      </span>
      <span className="w-10">
        <Avatar user={owner} />
      </span>
      <span className="w-24 text-ink-muted max-md:hidden">{project.dueOn === null ? '' : dayLabel(project.dueOn)}</span>
      <span className="flex w-28 items-center gap-2 text-ink-muted tabular-nums max-md:hidden">
        {project.loaded && (
          <>
            <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-active">
              <span className="block h-full rounded-full bg-accent" style={{ width: `${percent}%` }} />
            </span>
            <span className="w-8 text-right text-mini">{percent}%</span>
          </>
        )}
      </span>
      <OpenInProviderOnHover url={project.url} className="absolute right-2.5" />
    </div>
  );
}
