import type { Project } from '@vinyasa/core';
import type { Store } from '../replica/index.ts';
import { byRelevance, favoriteProjectIds, isOwn } from './own-projects.ts';

const DAY_MS = 86_400_000;
const RECENT_DAYS = 60;
const MAX_SUGGESTIONS = 5;
const PARENT_SCORE = 10_000;

export interface RankedProject {
  project: Project;
  section: 'Selected' | 'Suggested' | 'My projects' | 'All projects';
  isOfParent: boolean;
}

export interface RankingContext {
  selectedIds: readonly string[];
  parentIds: readonly string[];
  workspaces?: readonly string[] | undefined;
}

export function rankedProjects(store: Store, { selectedIds, parentIds, workspaces }: RankingContext): RankedProject[] {
  const parentProjectIds = new Set(parentIds.flatMap((id) => store.get('task', id)?.placements ?? []).map(({ projectId }) => projectId));
  const scores = recentWorkOf(store);
  parentProjectIds.forEach((id) => scores.set(id, (scores.get(id) ?? 0) + PARENT_SCORE));

  const projects = (workspaces?.flatMap((workspace) => store.allIn(workspace, 'project')) ?? store.all('project')).toSorted(
    byRelevance(store),
  );
  const favoriteIds = favoriteProjectIds(store);
  const scoreOf = ({ id }: Project) => scores.get(id) ?? 0;
  const suggested = projects
    .filter((project) => scoreOf(project) > 0 && !selectedIds.includes(project.id))
    .toSorted((left, right) => scoreOf(right) - scoreOf(left))
    .slice(0, MAX_SUGGESTIONS);
  const suggestedIds = new Set(suggested.map(({ id }) => id));

  const isSelected = ({ id }: Project) => selectedIds.includes(id);
  const others = projects.filter((project) => !isSelected(project) && !suggestedIds.has(project.id));
  const isMine = (project: Project) => favoriteIds.has(project.id) || isOwn(project, store.userIds);
  const inSection = (section: RankedProject['section']) => (project: Project) => ({
    project,
    section,
    isOfParent: parentProjectIds.has(project.id),
  });
  return [
    ...projects.filter(isSelected).map(inSection('Selected')),
    ...suggested.map(inSection('Suggested')),
    ...others.filter(isMine).map(inSection('My projects')),
    ...others.filter((project) => !isMine(project)).map(inSection('All projects')),
  ];
}

function recentWorkOf(store: Store): Map<string, number> {
  const since = new Date(Date.now() - RECENT_DAYS * DAY_MS).toISOString();
  const isMe = (id: string | null) => id !== null && store.userIds.has(id);
  const counts = new Map<string, number>();
  for (const { assigneeId, creatorId, updatedAt, placements } of store.all('task')) {
    if ((isMe(assigneeId) || isMe(creatorId)) && updatedAt > since) {
      placements.forEach(({ projectId }) => counts.set(projectId, (counts.get(projectId) ?? 0) + 1));
    }
  }
  return counts;
}
