import { useRecord } from '../replica/index.ts';

const FIXED_NAMES: Record<string, string> = {
  inbox: 'Inbox',
  'my-issues': 'My issues',
  all: 'All issues',
  projects: 'Projects',
  agents: 'Connected agents',
};

export function usePageName(path: string): string | undefined {
  const [, page = '', id = null] = path.split('/');
  const project = useRecord('project', page === 'project' ? id : null);
  const view = useRecord('view', page === 'view' ? id : null);
  return project?.name ?? view?.name ?? FIXED_NAMES[page];
}
