import { useEffect } from 'react';
import { useLocation } from 'wouter';
import { useRecord } from '../replica/index.ts';
import { usePageName } from './page-name.ts';

const APP_NAME = 'Vinyasa';

export function usePageTitle(): void {
  const [path] = useLocation();
  const [, page = '', id = null] = path.split('/');
  const pageName = usePageName(path);
  const notification = useRecord('notification', page === 'inbox' ? id : null);
  const task = useRecord('task', page === 'issue' ? id : (notification?.taskId ?? null));

  const issueTitle = task && [task.key, task.title].filter((part) => part !== null).join(' ');
  const title = issueTitle ?? notification?.title ?? pageName;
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
