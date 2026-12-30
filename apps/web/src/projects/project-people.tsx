import type { Project } from '@vinyasa/core';
import { useQuery } from '../replica/index.ts';
import { Avatar } from '../ui/avatar.tsx';

const MAX_FACES = 3;

export function ProjectPeople({ project: { ownerId, memberIds } }: { project: Project }) {
  const people = useQuery(
    ['user'],
    (store) => [...new Set([...(ownerId === null ? [] : [ownerId]), ...memberIds])].flatMap((id) => store.get('user', id) ?? []),
    [ownerId, memberIds],
  );
  if (people.length === 0) {
    return null;
  }
  return (
    <span className="flex shrink-0 items-center pl-0.5">
      {people.slice(0, MAX_FACES).map((user) => (
        <span key={user.id} className="-ml-0.5 rounded-full ring-1 ring-raised">
          <Avatar user={user} size={20} />
        </span>
      ))}
      {people.length > MAX_FACES && <span className="pl-1 text-micro text-ink-faint tabular-nums">+{people.length - MAX_FACES}</span>}
    </span>
  );
}
