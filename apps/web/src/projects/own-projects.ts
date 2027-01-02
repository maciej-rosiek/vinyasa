import type { Project } from '@vinyasa/core';
import { byName } from '@vinyasa/lists';
import { useQuery } from '../replica/index.ts';
import type { Store } from '../replica/index.ts';

export function isOwn({ ownerId, memberIds }: Project, userIds: ReadonlySet<string>): boolean {
  return (ownerId !== null && userIds.has(ownerId)) || memberIds.some((id) => userIds.has(id));
}

export function favoriteProjectIds(store: Store): ReadonlySet<string> {
  const favorites = store.all('favorite').toSorted((left, right) => left.createdAt.localeCompare(right.createdAt));
  return new Set(favorites.map(({ projectId }) => projectId));
}

export function byRelevance(store: Store): (left: Project, right: Project) => number {
  const favorites = favoriteProjectIds(store);
  const rank = (project: Project) => (favorites.has(project.id) ? 0 : isOwn(project, store.userIds) ? 1 : 2);
  return (left, right) => rank(left) - rank(right) || byName(left, right);
}

export function useSidebarProjects(): { favorites: Project[]; own: Project[] } {
  return useQuery(
    ['project', 'favorite'],
    (store) => {
      const favoriteIds = favoriteProjectIds(store);
      return {
        favorites: [...favoriteIds].flatMap((id) => store.get('project', id) ?? []),
        own: store
          .all('project')
          .filter((project) => isOwn(project, store.userIds) && !favoriteIds.has(project.id))
          .toSorted(byName),
      };
    },
    [],
  );
}
