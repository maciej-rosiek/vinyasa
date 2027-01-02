import type { Priority, Project, Status, StatusKind } from './model.ts';

export const BUILT_IN_PROVIDER = 'vinyasa';

export const PROJECT_COLORS = ['#5b62d6', '#3f8fd9', '#2f9e8f', '#4aa564', '#d9a22b', '#d9743a', '#d9534f', '#b65cc4', '#7a7f8c'] as const;

const ALL_LEVELS: Priority[] = [1, 2, 3, 4];

const FIRST_STATUSES: [StatusKind, string][] = [
  ['backlog', 'Backlog'],
  ['unstarted', 'To do'],
  ['started', 'In progress'],
  ['completed', 'Done'],
  ['canceled', 'Canceled'],
];

export interface NewProject {
  projectId: string;
  name: string;
  color: string;
  isPrivate: boolean;
}

export function firstStatusesOf(projectId: string): Status[] {
  return FIRST_STATUSES.map(([kind, name]) => ({ id: `${projectId}/${kind}`, name, kind }));
}

export function builtInProject({ projectId, name, color, isPrivate }: NewProject, ownerId: string): Project {
  return {
    id: projectId,
    teamId: null,
    name,
    color,
    ownerId,
    memberIds: [ownerId],
    startOn: null,
    dueOn: null,
    health: null,
    url: '',
    isPrivate,
    statuses: firstStatusesOf(projectId),
    properties: [],
    statusField: null,
    priorities: ALL_LEVELS,
    hasEstimate: true,
    settings: [],
    loaded: true,
  };
}
