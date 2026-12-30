import type { Task } from '@vinyasa/core';
import { CalendarDays, CircleDashed, Copy, ExternalLink, Folder, Gauge, Link2, SignalHigh, Tag, Trash2, UserRound } from 'lucide-react';
import { useReplica } from '../replica/index.ts';
import { useActions } from '../tasks/actions.ts';
import { clearSelection } from '../tasks/targets.ts';
import { Menu } from '../ui/menu.tsx';
import type { MenuOption, MenuProps } from '../ui/menu.tsx';
import { showToast } from '../ui/toasts.tsx';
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
  const { session } = useReplica();
  const [first] = tasks;
  const options: MenuOption[] = [
    { id: 'status', label: 'Status', icon: <CircleDashed size={SIZE} />, hint: 'S' },
    { id: 'assignee', label: 'Assignee', icon: <UserRound size={SIZE} />, hint: 'A' },
    { id: 'priority', label: 'Priority', icon: <SignalHigh size={SIZE} />, hint: 'P' },
    { id: 'labels', label: 'Labels', icon: <Tag size={SIZE} />, hint: 'L' },
    { id: 'project', label: 'Projects', icon: <Folder size={SIZE} />, hint: 'Shift P' },
    { id: 'dueOn', label: 'Due date', icon: <CalendarDays size={SIZE} />, hint: 'Shift D' },
    { id: 'estimate', label: 'Estimate', icon: <Gauge size={SIZE} />, hint: 'Shift E' },
    { id: 'copyLink', label: 'Copy link', icon: <Link2 size={SIZE} />, separated: true },
    { id: 'copyTitle', label: 'Copy title', icon: <Copy size={SIZE} /> },
    ...(tasks.length === 1 && first?.url
      ? [{ id: 'open', label: `Open in ${session.provider.name}`, icon: <ExternalLink size={SIZE} /> }]
      : []),
    { id: 'delete', label: 'Delete', icon: <Trash2 size={SIZE} />, hint: 'Del', separated: true },
  ];

  function choose(id: string): void {
    const submenu = SUBMENUS[id];
    if (submenu) {
      queueMicrotask(() => openedPicker.set({ kind: submenu, taskIds: tasks.map((task) => task.id), anchor }));
      return;
    }
    if (id === 'copyLink') {
      copy(tasks.map((task) => `${location.origin}/issue/${task.id}`).join('\n'), 'Link copied');
    } else if (id === 'copyTitle') {
      copy(tasks.map(({ title }) => title).join('\n'), 'Title copied');
    } else if (id === 'open' && first) {
      window.open(first.url, '_blank', 'noreferrer');
    } else if (id === 'delete') {
      actions.delete(tasks.map((task) => task.id));
      clearSelection();
    }
  }

  return <Menu anchor={anchor} options={options} placeholder="Type an action..." onChoose={choose} onClose={closePicker} />;
}

function copy(text: string, title: string): void {
  void navigator.clipboard.writeText(text).then(
    () => showToast({ title }),
    () => showToast({ title: 'The browser refused to copy' }),
  );
}
