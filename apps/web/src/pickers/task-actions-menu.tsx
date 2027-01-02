import type { Task } from '@vinyasa/core';
import { commonStatusLabel, fieldOf, keyPropertiesOf } from '@vinyasa/lists';
import {
  ArrowDownToLine,
  ArrowUpToLine,
  CalendarDays,
  CircleDashed,
  CircleDot,
  Copy,
  ExternalLink,
  Folder,
  Gauge,
  Link2,
  SignalHigh,
  Tag,
  Trash2,
  UserRound,
} from 'lucide-react';
import { useStore, useWorkspaceOf } from '../replica/index.ts';
import { useActions } from '../tasks/actions.ts';
import { arrangement, clearSelection } from '../tasks/targets.ts';
import { copyText } from '../ui/copy.ts';
import { Menu } from '../ui/menu.tsx';
import type { MenuOption, MenuProps } from '../ui/menu.tsx';
import { closePicker, openedPicker } from './picker-state.ts';
import type { PickerKind } from './picker-state.ts';

const SUBMENUS: Record<string, PickerKind> = {
  status: 'status',
  priority: 'priority',
  assignee: 'assignee',
  labels: 'labels',
  project: 'project',
  dueOn: 'dueOn',
  estimate: 'estimate',
};

const SIZE = 15;

export function TaskActionsMenu({ tasks, anchor }: { tasks: Task[] } & Pick<MenuProps, 'anchor'>) {
  const actions = useActions();
  const store = useStore();
  const [first] = tasks;
  const workspace = useWorkspaceOf('task', first?.id ?? null);
  const arranged = arrangement.value;
  const keyProperties = keyPropertiesOf(store, tasks);
  const canMove = arranged !== null && tasks.every(({ id }) => arranged.taskIds.includes(id));
  const options: MenuOption[] = [
    ...keyProperties.map(({ id, name }, index) => ({
      id: fieldOf({ id }),
      label: name,
      icon: <CircleDot size={SIZE} />,
      hint: index === 0 ? 'Shift S' : '',
    })),
    { id: 'status', label: commonStatusLabel(store, tasks), icon: <CircleDashed size={SIZE} />, hint: 'S' },
    { id: 'assignee', label: 'Assignee', icon: <UserRound size={SIZE} />, hint: 'A' },
    { id: 'priority', label: 'Priority', icon: <SignalHigh size={SIZE} />, hint: 'P' },
    { id: 'labels', label: 'Labels', icon: <Tag size={SIZE} />, hint: 'L' },
    { id: 'project', label: 'Projects', icon: <Folder size={SIZE} />, hint: 'Shift P' },
    { id: 'dueOn', label: 'Due date', icon: <CalendarDays size={SIZE} />, hint: 'Shift D' },
    { id: 'estimate', label: 'Estimate', icon: <Gauge size={SIZE} />, hint: 'Shift E' },
    ...(canMove
      ? [
          { id: 'top', label: 'Move to top', icon: <ArrowUpToLine size={SIZE} />, hint: 'Alt Shift ↑', separated: true },
          { id: 'bottom', label: 'Move to bottom', icon: <ArrowDownToLine size={SIZE} />, hint: 'Alt Shift ↓' },
        ]
      : []),
    { id: 'copyLink', label: 'Copy link', icon: <Link2 size={SIZE} />, separated: true },
    { id: 'copyTitle', label: 'Copy title', icon: <Copy size={SIZE} /> },
    ...(tasks.length === 1 && first?.url
      ? [{ id: 'open', label: `Open in ${workspace?.provider.name}`, icon: <ExternalLink size={SIZE} />, hint: 'O' }]
      : []),
    { id: 'delete', label: 'Delete', icon: <Trash2 size={SIZE} />, hint: 'Del', separated: true },
  ];

  function choose(id: string): void {
    const property = keyProperties.find((candidate) => fieldOf(candidate) === id);
    const submenu = property ? 'property' : SUBMENUS[id];
    if (submenu) {
      queueMicrotask(() => openedPicker.set({ kind: submenu, taskIds: tasks.map((task) => task.id), anchor, propertyId: property?.id }));
      return;
    }
    if (id === 'top' || id === 'bottom') {
      arranged?.move(
        tasks.map((task) => task.id),
        id,
      );
    } else if (id === 'copyLink') {
      copyText(tasks.map((task) => `${location.origin}/issue/${task.id}`).join('\n'), 'Link copied');
    } else if (id === 'copyTitle') {
      copyText(tasks.map(({ title }) => title).join('\n'), 'Title copied');
    } else if (id === 'open' && first) {
      window.open(first.url, '_blank', 'noreferrer');
    } else if (id === 'delete') {
      actions.delete(tasks.map((task) => task.id));
      clearSelection();
    }
  }

  return <Menu anchor={anchor} options={options} placeholder="Type an action..." onChoose={choose} onClose={closePicker} />;
}
