import type { Priority, Status, User } from '@vinyasa/core';
import { useMemo } from 'react';
import { ProjectPeople } from '../projects/project-people.tsx';
import { rankedProjects } from '../projects/ranked-projects.ts';
import { useQuery, useReplica } from '../replica/index.ts';
import { byName } from '../tasks/actions.ts';
import { progressOf } from '../tasks/statuses.ts';
import { Avatar } from '../ui/avatar.tsx';
import { inDays, parseDay, weekdayLabel } from '../ui/dates.ts';
import { PRIORITY_LABEL, PriorityIcon, StatusIcon } from '../ui/icons.tsx';
import type { MenuOption } from '../ui/menu.tsx';

export const NONE = 'none';
export const ALL_PRIORITIES: Priority[] = [0, 1, 2, 3, 4];

export function Dot({ color }: { color: string }) {
  return <span className="inline-block size-2.5 shrink-0 rounded-full" style={{ background: color }} />;
}

export function ProjectMark({ color, size = 14 }: { color: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" className="shrink-0" aria-hidden="true" fill="none" stroke={color}>
      <path d="M7 1.2 12 4v6L7 12.8 2 10V4z" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M7 4.8 9 5.9v2.2L7 9.2 5 8.1V5.9z" fill={color} strokeWidth="0.5" />
    </svg>
  );
}

export function statusOptions(statuses: Status[], currentId: string | null): MenuOption[] {
  return statuses.map((status, index) => ({
    id: status.id,
    label: status.name,
    icon: <StatusIcon kind={status.kind} progress={progressOf(status, statuses)} />,
    checked: status.id === currentId,
    hint: index < 9 ? String(index + 1) : undefined,
  }));
}

export function priorityOptions(current: Priority | null, allowed: Priority[] = ALL_PRIORITIES): MenuOption[] {
  return allowed.map((priority) => ({
    id: String(priority),
    label: PRIORITY_LABEL[priority],
    icon: <PriorityIcon priority={priority} />,
    checked: priority === current,
  }));
}

export function priorityFrom(id: string): Priority {
  return ALL_PRIORITIES.find((priority) => String(priority) === id) ?? 0;
}

export function useUserOptions(currentId: string | null | undefined, { withNone = true }: { withNone?: boolean } = {}): MenuOption[] {
  const { session } = useReplica();
  const users = useQuery(['user'], (store) => store.all('user').toSorted(byName), []);
  return useMemo(() => {
    const optionOf = (user: User): MenuOption => ({
      id: user.id,
      label: user.name,
      icon: <Avatar user={user} />,
      keywords: `${user.email ?? ''} ${user.id === session.userId ? 'me' : ''}`,
      checked: user.id === currentId,
    });
    const me = users.filter(({ id }) => id === session.userId);
    const others = users.filter(({ id }) => id !== session.userId);
    const none: MenuOption = { id: NONE, label: 'No assignee', icon: <Avatar user={undefined} />, checked: currentId === null };
    return [...(withNone ? [none] : []), ...[...me, ...others].map(optionOf)];
  }, [users, currentId, withNone, session.userId]);
}

export function useLabelOptions(checkedIds: readonly string[]): MenuOption[] {
  const labels = useQuery(['label'], (store) => store.all('label').toSorted(byName), []);
  return labels.map(({ id, name, color }) => ({ id, label: name, icon: <Dot color={color} />, checked: checkedIds.includes(id) }));
}

export interface ProjectOptionsContext {
  withNone?: boolean;
  selectedFirst?: readonly string[];
  parentIds?: readonly string[];
}

export function useProjectOptions(
  checkedIds: readonly string[],
  { withNone = false, selectedFirst = checkedIds, parentIds = [] }: ProjectOptionsContext = {},
): MenuOption[] {
  const { session } = useReplica();
  const projects = useQuery(
    ['project', 'team', 'favorite'],
    (store) =>
      rankedProjects(store, { userId: session.userId, selectedIds: selectedFirst, parentIds }).map((ranked) => ({
        ...ranked,
        team: store.get('team', ranked.project.teamId ?? '')?.name,
      })),
    [session.userId, selectedFirst.join(), parentIds.join()],
  );
  return [
    ...(withNone ? [{ id: NONE, label: 'No project', checked: checkedIds.length === 0 }] : []),
    ...projects.map(({ project, section, isOfParent, team }) => ({
      id: project.id,
      label: project.name,
      icon: <ProjectMark color={project.color} />,
      detail: [team, isOfParent ? 'project of the parent issue' : undefined].filter((part) => part !== undefined).join(' · '),
      trailing: <ProjectPeople project={project} />,
      section,
      keywords: team,
      checked: checkedIds.includes(project.id),
    })),
  ];
}

export function dayOptions(current: string | null): MenuOption[] {
  const today = new Date().getDay();
  const presets: [string, number][] = [
    ['Today', 0],
    ['Tomorrow', 1],
    ['End of this week', (5 - today + 7) % 7],
    ['In one week', 7],
    ['In two weeks', 14],
  ];
  return [
    ...presets.map(([label, days]) => ({ id: inDays(days), label, hint: weekdayLabel(inDays(days)), checked: inDays(days) === current })),
    ...(current === null ? [] : [{ id: NONE, label: 'No date', separated: true }]),
  ].filter((option, index, all) => all.findIndex(({ id }) => id === option.id) === index);
}

export function typedDayOptions(query: string): MenuOption[] {
  const day = parseDay(query);
  return day === null ? [] : [{ id: day, label: weekdayLabel(day), hint: day }];
}

export function estimateOptions(current: number | null): MenuOption[] {
  return [
    { id: NONE, label: 'No estimate', checked: current === null },
    ...[1, 2, 3, 5, 8].map((points) => ({
      id: String(points),
      label: `${points} ${points === 1 ? 'point' : 'points'}`,
      checked: points === current,
    })),
  ];
}

export function typedEstimateOptions(query: string): MenuOption[] {
  const points = Number(query);
  return query.trim() === '' || !Number.isFinite(points) || points < 0 || [1, 2, 3, 5, 8].includes(points)
    ? []
    : [{ id: String(points), label: `${points} points` }];
}
