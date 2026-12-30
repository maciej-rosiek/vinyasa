import type { Project } from '@vinyasa/core';
import { useQuery, useReplica } from '../replica/index.ts';
import type { Store } from '../replica/index.ts';
import { byName } from '../tasks/actions.ts';

export function isOwn({ ownerId, memberIds }: Project, userId: string): boolean {
  return ownerId === userId || memberIds.includes(userId);
}

export function favoriteProjectIds(store: Store): ReadonlySet<string> {
  const favorites = store.all('favorite').toSorted((left, right) => left.createdAt.localeCompare(right.createdAt));
  return new Set(favorites.map(({ projectId }) => projectId));
}

export function byRelevance(store: Store, userId: string): (left: Project, right: Project) => number {
  const favorites = favoriteProjectIds(store);
  const rank = (project: Project) => (favorites.has(project.id) ? 0 : isOwn(project, userId) ? 1 : 2);
  return (left, right) => rank(left) - rank(right) || byName(left, right);
}

export function useSidebarProjects(): { favorites: Project[]; own: Project[] } {
  const { session } = useReplica();
  return useQuery(
    ['project', 'favorite'],
    (store) => {
      const favoriteIds = favoriteProjectIds(store);
      return {
        favorites: [...favoriteIds].flatMap((id) => store.get('project', id) ?? []),
        own: store
          .all('project')
          .filter((project) => isOwn(project, session.userId) && !favoriteIds.has(project.id))
          .toSorted(byName),
      };
    },
    [session.userId],
  );
}
