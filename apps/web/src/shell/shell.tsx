import { keyPropertiesOf } from '@vinyasa/lists';
import { Suspense, lazy, useEffect } from 'react';
import { Redirect, Route, Switch, useLocation } from 'wouter';
import { NewProjectHost } from '../projects/new-project.tsx';
import { InboxPage } from '../inbox/inbox-page.tsx';
import { AllIssuesPage, MyIssuesPage, ProjectPage } from '../lists/pages.tsx';
import { ViewPage } from '../lists/views.tsx';
import { Notice } from '../lists/task-screen.tsx';
import { anchorOfTask, openPicker } from '../pickers/picker-state.ts';
import type { PickerKind } from '../pickers/picker-state.ts';
import { TaskPickerHost } from '../pickers/task-picker.tsx';
import { ProjectsPage } from '../projects/projects-page.tsx';
import { useStore } from '../replica/index.ts';
import { PullRequestPage } from '../reviews/pull-request-page.tsx';
import { ReviewsPage } from '../reviews/reviews-page.tsx';
import { preloadEditor } from '../rich-text/index.tsx';
import { useActions } from '../tasks/actions.ts';
import { openComposer } from '../tasks/composer-state.ts';
import { ComposerHost } from '../tasks/composer.tsx';
import { clearSelection, openedTask, targetIds } from '../tasks/targets.ts';
import { ImageViewerHost } from '../tasks/image-viewer.tsx';
import { TaskPage } from '../tasks/task-page.tsx';
import { useShortcuts } from '../ui/shortcuts.ts';
import { useOrigins } from './back-link.tsx';
import { CommandMenuHost, commandMenuIsOpen } from './command-menu.tsx';
import { HelpHost, helpIsOpen } from './help.tsx';
import { sidebarIsOpen } from './screen-header.tsx';
import { Sidebar } from './sidebar.tsx';
import { usePageTitle } from './use-page-title.ts';

const AgentsPage = lazy(async () => ({ default: (await import('../agents/agents-page.tsx')).AgentsPage }));
const WorkspacesPage = lazy(async () => ({ default: (await import('../workspaces/workspaces-page.tsx')).WorkspacesPage }));
const WorkspaceSettingsPage = lazy(async () => ({
  default: (await import('../workspaces/workspace-settings-page.tsx')).WorkspaceSettingsPage,
}));

export function Shell({ onSessionChanged }: { onSessionChanged(): Promise<void> }) {
  useGlobalShortcuts();
  usePageTitle();
  useOrigins();
  useEffect(preloadEditor, []);
  return (
    <div className="flex h-full">
      <Sidebar />
      <main className="m-2 ml-0 flex min-w-0 flex-1 flex-col overflow-hidden rounded-lg border border-line bg-panel max-md:ml-2">
        <Suspense>
          <Switch>
            <Route path="/inbox/:id?">{({ id }) => <InboxPage notificationId={id ?? null} />}</Route>
            <Route path="/my-issues/:tab?">
              {({ tab }) => <MyIssuesPage tab={tab === 'created' || tab === 'subscribed' ? tab : 'assigned'} />}
            </Route>
            <Route path="/all">{() => <AllIssuesPage />}</Route>
            <Route path="/projects/:tab?">{({ tab }) => <ProjectsPage tab={tab === 'mine' || tab === 'favorites' ? tab : 'all'} />}</Route>
            <Route path="/project/:id">{({ id }) => <ProjectPage key={id} projectId={id} />}</Route>
            <Route path="/view/:id">{({ id }) => <ViewPage viewId={id} />}</Route>
            <Route path="/issue/:id">{({ id }) => <TaskPage taskId={id} />}</Route>
            <Route path="/reviews/:tab?">{({ tab }) => <ReviewsPage tab={tab === 'all' ? 'all' : 'mine'} />}</Route>
            <Route path="/review/:owner/:name/:number/:tab?">
              {({ owner, name, number, tab }) => (
                <PullRequestPage
                  address={{ repository: `${owner}/${name}`, number: Number(number) }}
                  tab={tab === 'changes' ? 'changes' : 'overview'}
                />
              )}
            </Route>
            <Route path="/agents">{() => <AgentsPage />}</Route>
            <Route path="/workspaces">{() => <WorkspacesPage onSessionChanged={onSessionChanged} />}</Route>
            <Route path="/workspace/:key">
              {({ key }) => <WorkspaceSettingsPage key={key} workspaceKey={decodeURIComponent(key)} onSessionChanged={onSessionChanged} />}
            </Route>
            <Route path="/">{() => <Redirect to="/my-issues" replace />}</Route>
            <Route>{() => <Notice message="There is nothing here." />}</Route>
          </Switch>
        </Suspense>
      </main>
      <TaskPickerHost />
      <ComposerHost />
      <NewProjectHost />
      <CommandMenuHost />
      <HelpHost />
      <ImageViewerHost />
    </div>
  );
}

function useGlobalShortcuts(): void {
  const actions = useActions();
  const store = useStore();
  const [path, navigate] = useLocation();
  const pick = (kind: PickerKind) => () => {
    const taskIds = targetIds();
    openPicker({ kind, taskIds, anchor: anchorOfTask(taskIds.length > 1 ? undefined : taskIds[0], kind) });
  };
  useShortcuts({
    c: () => openComposer(path.startsWith('/project/') ? { projectId: path.split('/')[2] ?? null } : {}),
    s: pick('status'),
    'shift+s': pickKeyProperty,
    p: pick('priority'),
    a: pick('assignee'),
    l: pick('labels'),
    'shift+p': pick('project'),
    'shift+d': pick('dueOn'),
    'shift+e': pick('estimate'),
    i: () => actions.assignToMe(targetIds()),
    o: () => openInProvider(),
    delete: () => remove(),
    'mod+backspace': () => remove(),
    'mod+k': () => {
      commandMenuIsOpen.set(true);
    },
    '/': () => commandMenuIsOpen.set(true),
    '?': () => helpIsOpen.set(true),
    'mod+b': () => sidebarIsOpen.set(!sidebarIsOpen.value),
    '[': () => sidebarIsOpen.set(!sidebarIsOpen.value),
    'mod+z': () => actions.undo(),
    'g i': () => navigate('/inbox'),
    'g m': () => navigate('/my-issues'),
    'g p': () => navigate('/projects'),
    'g a': () => navigate('/all'),
    'g r': () => navigate('/reviews'),
  });

  function pickKeyProperty(): void {
    const taskIds = targetIds();
    const [property] = keyPropertiesOf(
      store,
      taskIds.flatMap((id) => store.get('task', id) ?? []),
    );
    if (property) {
      const anchor = anchorOfTask(taskIds.length > 1 ? undefined : taskIds[0], 'property');
      openPicker({ kind: 'property', taskIds, anchor, propertyId: property.id });
    }
  }

  function openInProvider(): void {
    const [id, ...others] = targetIds();
    const url = id === undefined || others.length > 0 ? '' : store.get('task', id)?.url;
    if (url) {
      window.open(url, '_blank', 'noreferrer');
    }
  }

  function remove(): void {
    const ids = targetIds();
    actions.delete(ids);
    clearSelection();
    if (openedTask.value !== null && ids.includes(openedTask.value)) {
      history.back();
    }
  }
}
