import { useEffect } from 'react';
import { useLocation } from 'wouter';
import { useRecord } from '../replica/index.ts';

const APP_NAME = 'Vinyasa';

const FIXED_TITLES: Record<string, string> = {
  inbox: 'Inbox',
  'my-issues': 'My issues',
  all: 'All issues',
  projects: 'Projects',
};

export function usePageTitle(): void {
  const [path] = useLocation();
  const [, page = '', id = null] = path.split('/');
  const project = useRecord('project', page === 'project' ? id : null);
  const view = useRecord('view', page === 'view' ? id : null);
  const notification = useRecord('notification', page === 'inbox' ? id : null);
  const task = useRecord('task', page === 'issue' ? id : (notification?.taskId ?? null));

  const issueTitle = task && [task.key, task.title].filter((part) => part !== null).join(' ');
  const title = issueTitle ?? notification?.title ?? project?.name ?? view?.name ?? FIXED_TITLES[page];
  useEffect(() => {
    document.title = title === undefined || title === '' ? APP_NAME : `${title} · ${APP_NAME}`;
  }, [title]);
  useEffect(
    () => () => {
      document.title = APP_NAME;
    },
    [],
  );
}
