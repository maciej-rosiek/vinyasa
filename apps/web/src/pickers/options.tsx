import type { Priority, RecordTypes, Status } from '@vinyasa/core';
import { PRIORITY_LABEL, byName, inDays, parseDay, progressOf, weekdayLabel } from '@vinyasa/lists';
import { useMemo } from 'react';
import { ProjectPeople } from '../projects/project-people.tsx';
import { rankedProjects } from '../projects/ranked-projects.ts';
import { useQuery, useReplica, useStore } from '../replica/index.ts';
import { Avatar } from '../ui/avatar.tsx';
import { PriorityIcon, StatusIcon } from '../ui/icons.tsx';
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

function useRecordsIn<Kind extends 'user' | 'label'>(
  kind: Kind,
  workspaces: readonly string[] | undefined,
): { record: RecordTypes[Kind]; hint: string | undefined }[] {
  const replica = useReplica();
  const isShared = (workspaces ?? replica.store.workspaces).length > 1;
  return useQuery(
    [kind],
    (store) => {
      const ids = new Set(workspaces?.flatMap((workspace) => store.allIn(workspace, kind).map(({ id }) => id)));
      return store
        .all(kind)
        .filter(({ id }) => workspaces === undefined || ids.has(id))
        .toSorted(byName)
        .map((record) => ({ record, hint: isShared ? replica.workspaceOf(kind, record.id)?.name : undefined }));
    },
    [replica, isShared, workspaces?.join()],
  );
}

export function useUserOptions(
  currentId: string | null | undefined,
  { withNone = true, workspaces }: { withNone?: boolean; workspaces?: readonly string[] | undefined } = {},
): MenuOption[] {
  const { userIds } = useStore();
  const users = useRecordsIn('user', workspaces);
  return useMemo(() => {
    const optionOf = ({ record: user, hint }: (typeof users)[number]): MenuOption => ({
      hint,
      id: user.id,
      label: user.name,
      icon: <Avatar user={user} />,
      keywords: `${user.email ?? ''} ${userIds.has(user.id) ? 'me' : ''}`,
      checked: user.id === currentId,
    });
    const me = users.filter(({ record }) => userIds.has(record.id));
    const others = users.filter(({ record }) => !userIds.has(record.id));
    const none: MenuOption = { id: NONE, label: 'No assignee', icon: <Avatar user={undefined} />, checked: currentId === null };
    return [...(withNone ? [none] : []), ...[...me, ...others].map(optionOf)];
  }, [users, currentId, withNone, userIds]);
}

export function useLabelOptions(checkedIds: readonly string[], workspaces?: readonly string[]): MenuOption[] {
  const labels = useRecordsIn('label', workspaces);
  return labels.map(({ record: { id, name, color }, hint }) => ({
    id,
    hint,
    label: name,
    icon: <Dot color={color} />,
    checked: checkedIds.includes(id),
  }));
}

export interface ProjectOptionsContext {
  withNone?: boolean;
  selectedFirst?: readonly string[];
  parentIds?: readonly string[];
  workspaces?: readonly string[] | undefined;
}

export function useProjectOptions(
  checkedIds: readonly string[],
  { withNone = false, selectedFirst = checkedIds, parentIds = [], workspaces }: ProjectOptionsContext = {},
): MenuOption[] {
  const replica = useReplica();
  const isShared = (workspaces ?? replica.store.workspaces).length > 1;
  const projects = useQuery(
    ['project', 'team', 'favorite'],
    (store) =>
      rankedProjects(store, { selectedIds: selectedFirst, parentIds, workspaces }).map((ranked) => ({
        ...ranked,
        team: store.get('team', ranked.project.teamId ?? '')?.name,
        workspace: isShared ? replica.workspaceOf('project', ranked.project.id)?.name : undefined,
      })),
    [replica, isShared, selectedFirst.join(), parentIds.join(), workspaces?.join()],
  );
  return [
    ...(withNone ? [{ id: NONE, label: 'No project', checked: checkedIds.length === 0 }] : []),
    ...projects.map(({ project, section, isOfParent, team, workspace }) => ({
      id: project.id,
      label: project.name,
      icon: <ProjectMark color={project.color} />,
      detail: [workspace, team, isOfParent ? 'project of the parent issue' : undefined].filter((part) => part !== undefined).join(' · '),
      trailing: <ProjectPeople project={project} />,
      section,
      keywords: `${team ?? ''} ${workspace ?? ''}`,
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
