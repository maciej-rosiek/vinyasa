import { projectIdOfSource } from '@vinyasa/core';
import type { Project } from '@vinyasa/core';
import { byName } from '@vinyasa/lists';
import {
  ChevronDown,
  CircleUserRound,
  Folder,
  GitPullRequest,
  Inbox,
  Layers,
  ListTodo,
  PanelLeft,
  Plus,
  Search,
  SquarePen,
  TriangleAlert,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { isOwnView } from '../lists/views.tsx';
import { ProjectMark } from '../pickers/options.tsx';
import { newProjectIsOpen } from '../projects/new-project.tsx';
import { useSidebarProjects } from '../projects/own-projects.ts';
import { useConnection, useQuery, useReplica } from '../replica/index.ts';
import { useReviewCount } from '../reviews/review-lists.ts';
import { openComposer } from '../tasks/composer-state.ts';
import { IconButton } from '../ui/button.tsx';
import { Logo } from '../ui/icons.tsx';
import { useSharedValue } from '../ui/keyed-state.ts';
import { ResizablePanel, panelSize } from '../ui/resizable-panel.tsx';
import { builtInWorkspacesOf } from '../workspaces/built-in.ts';
import { AccountMenu } from './account-menu.tsx';
import { commandMenuIsOpen } from './command-menu.tsx';
import { sidebarIsOpen } from './screen-header.tsx';

const SIZE = 15;
const sidebarSize = panelSize('sidebar', { initial: 244, min: 180, max: 480 });

export function Sidebar() {
  const isOpen = useSharedValue(sidebarIsOpen);
  const [path] = useLocation();
  useEffect(() => {
    if (matchMedia('(max-width: 767px)').matches) {
      sidebarIsOpen.set(false);
    }
  }, [path]);
  const { session } = useReplica();
  const [firstWorkspace, secondWorkspace] = session.workspaces;
  const [menuAnchor, setMenuAnchor] = useState<Element | null>(null);
  const unread = useQuery(['notification'], (store) => store.all('notification').filter(({ read }) => !read).length, []);
  const views = useQuery(
    ['view', 'project'],
    (store) =>
      store
        .all('view')
        .filter((view) => {
          const projectId = projectIdOfSource(view.source);
          return projectId === null || (isOwnView(view, store.userIds) && store.has('project', projectId));
        })
        .toSorted(byName),
    [],
  );
  const waitingReviews = useReviewCount();
  const { favorites, own } = useSidebarProjects();
  if (!isOpen) {
    return null;
  }
  return (
    <ResizablePanel
      size={sidebarSize}
      edge="right"
      label="Resize the sidebar"
      className="relative h-full w-(--panel-width) max-w-[50vw] shrink-0 max-md:absolute max-md:z-40 max-md:max-w-none max-md:bg-app max-md:shadow-popover"
    >
      <nav aria-label="Main" className="flex h-full flex-col">
        <div className="flex h-13 items-center gap-1 pr-2 pl-3">
          <button
            type="button"
            onClick={(event) => setMenuAnchor(event.currentTarget)}
            className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 py-1 hover:bg-active"
          >
            <Logo size={20} />
            <span className="truncate font-semibold">{secondWorkspace ? 'All workspaces' : firstWorkspace?.name}</span>
            <ChevronDown size={12} className="shrink-0 text-ink-faint" />
          </button>
          <IconButton label="Search and commands" onClick={() => commandMenuIsOpen.set(true)}>
            <Search size={SIZE} />
          </IconButton>
          <IconButton label="New issue" onClick={() => openComposer()}>
            <SquarePen size={SIZE} />
          </IconButton>
        </div>
        {menuAnchor && <AccountMenu anchor={menuAnchor} onClose={() => setMenuAnchor(null)} />}
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
          <NavItem href="/inbox" icon={<Inbox size={SIZE} />} badge={unread}>
            Inbox
          </NavItem>
          {session.codeHost && (
            <NavItem href="/reviews" icon={<GitPullRequest size={SIZE} />} badge={waitingReviews}>
              Reviews
            </NavItem>
          )}
          <NavItem href="/my-issues" icon={<CircleUserRound size={SIZE} />}>
            My issues
          </NavItem>
          <NavItem href="/all" icon={<ListTodo size={SIZE} />}>
            All issues
          </NavItem>
          <NavItem href="/projects" icon={<Folder size={SIZE} />}>
            Projects
          </NavItem>
          {views.length > 0 && (
            <Section title="Views">
              {views.map(({ id, name }) => (
                <NavItem key={id} href={`/view/${id}`} icon={<Layers size={SIZE} />}>
                  {name}
                </NavItem>
              ))}
            </Section>
          )}
          <ProjectSection title="Favorites" projects={favorites} />
          <OwnProjects projects={own} />
          {session.workspaces
            .filter(({ isConnected }) => !isConnected)
            .map(({ key, name, provider }) => (
              <Link
                key={key}
                href="/workspaces"
                className="mt-5 flex items-start gap-2 rounded-md px-2 py-1 text-mini text-ink-muted hover:bg-hover hover:text-ink"
              >
                <TriangleAlert size={13} className="mt-0.5 shrink-0 text-danger" />
                {name} is not up to date. Connect {provider.name} again
              </Link>
            ))}
          {favorites.length + own.length === 0 && <EmptyProjects canCreate={builtInWorkspacesOf(session).length > 0} />}
        </div>
        <Footer />
      </nav>
    </ResizablePanel>
  );
}

function OwnProjects({ projects }: { projects: Project[] }) {
  const { session, store } = useReplica();
  if (session.workspaces.length === 1) {
    return <ProjectSection title="My projects" projects={projects} />;
  }
  const byWorkspace = Map.groupBy(projects, ({ id }) => store.workspaceOf('project', id));
  return session.workspaces.map(({ key, name }) => <ProjectSection key={key} title={name} projects={byWorkspace.get(key) ?? []} />);
}

function EmptyProjects({ canCreate }: { canCreate: boolean }) {
  return canCreate ? (
    <button
      type="button"
      onClick={() => newProjectIsOpen.set(true)}
      className="mt-5 flex h-7 w-full items-center gap-2.5 rounded-md px-2 font-medium text-ink-muted hover:bg-hover hover:text-ink"
    >
      <Plus size={SIZE} /> New project
    </button>
  ) : (
    <p className="mt-5 px-2 text-mini text-ink-faint">Star a project on the Projects page to keep it here.</p>
  );
}

function ProjectSection({ title, projects }: { title: string; projects: Project[] }) {
  if (projects.length === 0) {
    return null;
  }
  return (
    <Section title={title}>
      {projects.map(({ id, name, color }) => (
        <NavItem key={id} href={`/project/${id}`} icon={<ProjectMark color={color} />}>
          {name}
        </NavItem>
      ))}
    </Section>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="mt-5">
      <h2 className="mb-1 px-2 text-mini font-medium text-ink-faint">{title}</h2>
      {children}
    </section>
  );
}

function NavItem({ href, icon, badge = 0, children }: { href: string; icon: ReactNode; badge?: number; children: ReactNode }) {
  const [path] = useLocation();
  const isActive = path === href || path.startsWith(`${href}/`);
  return (
    <Link
      href={href}
      draggable={false}
      aria-current={isActive ? 'page' : undefined}
      className={`mb-px flex h-7 items-center gap-2.5 rounded-md px-2 font-medium ${isActive ? 'bg-active text-ink' : 'text-ink-muted hover:bg-hover hover:text-ink'}`}
    >
      <span className="flex w-4 shrink-0 justify-center">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {badge > 0 && <span className="text-mini text-ink-faint tabular-nums">{badge}</span>}
    </Link>
  );
}

function Footer() {
  const { connection } = useConnection();
  return (
    <div className="flex h-10 shrink-0 items-center gap-2 px-4">
      <IconButton label="Hide sidebar" className="-ml-1.5" onClick={() => sidebarIsOpen.set(false)}>
        <PanelLeft size={15} />
      </IconButton>
      {connection === 'offline' && (
        <span className="flex items-center gap-1.5 text-mini text-ink-muted" role="status">
          <span className="size-1.5 rounded-full bg-[#d9822b]" /> Offline, changes are kept
        </span>
      )}
    </div>
  );
}
