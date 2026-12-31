import { projectIdOfSource } from '@vinyasa/core';
import type { Project } from '@vinyasa/core';
import { byName } from '@vinyasa/lists';
import { ChevronDown, CircleUserRound, Folder, GitPullRequest, Inbox, Layers, ListTodo, PanelLeft, Search, SquarePen } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { isOwnView } from '../lists/views.tsx';
import { ProjectMark } from '../pickers/options.tsx';
import { useSidebarProjects } from '../projects/own-projects.ts';
import { useConnection, useQuery, useReplica } from '../replica/index.ts';
import { useReviewCount } from '../reviews/review-lists.ts';
import { openComposer } from '../tasks/composer-state.ts';
import { IconButton } from '../ui/button.tsx';
import { Logo } from '../ui/icons.tsx';
import { useSharedValue } from '../ui/keyed-state.ts';
import { ResizablePanel, panelSize } from '../ui/resizable-panel.tsx';
import { AccountMenu } from './account-menu.tsx';
import { commandMenuIsOpen } from './command-menu.tsx';
import { sidebarIsOpen } from './screen-header.tsx';

const SIZE = 15;
const sidebarSize = panelSize('sidebar', { initial: 244, min: 180, max: 480 });

export function Sidebar({ onSessionChanged }: { onSessionChanged(): Promise<void> }) {
  const isOpen = useSharedValue(sidebarIsOpen);
  const [path] = useLocation();
  useEffect(() => {
    if (matchMedia('(max-width: 767px)').matches) {
      sidebarIsOpen.set(false);
    }
  }, [path]);
  const { session } = useReplica();
  const [menuAnchor, setMenuAnchor] = useState<Element | null>(null);
  const unread = useQuery(['notification'], (store) => store.all('notification').filter(({ read }) => !read).length, []);
  const views = useQuery(
    ['view'],
    (store) =>
      store
        .all('view')
        .filter((view) => isOwnView(view, session.userId) || projectIdOfSource(view.source) === null)
        .toSorted(byName),
    [session.userId],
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
            <span className="truncate font-semibold">{session.workspace.name}</span>
            <ChevronDown size={12} className="shrink-0 text-ink-faint" />
          </button>
          <IconButton label="Search and commands" onClick={() => commandMenuIsOpen.set(true)}>
            <Search size={SIZE} />
          </IconButton>
          <IconButton label="New issue" onClick={() => openComposer()}>
            <SquarePen size={SIZE} />
          </IconButton>
        </div>
        {menuAnchor && <AccountMenu anchor={menuAnchor} onClose={() => setMenuAnchor(null)} onSessionChanged={onSessionChanged} />}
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
          <ProjectSection title="My projects" projects={own} />
          {favorites.length + own.length === 0 && (
            <p className="mt-5 px-2 text-mini text-ink-faint">Star a project on the Projects page to keep it here.</p>
          )}
        </div>
        <Footer />
      </nav>
    </ResizablePanel>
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
