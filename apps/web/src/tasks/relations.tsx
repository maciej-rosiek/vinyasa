import type { Task } from '@vinyasa/core';
import { findTasks } from '@vinyasa/lists';
import { Plus, X } from 'lucide-react';
import { useCallback, useState } from 'react';
import { Link } from 'wouter';
import { useQuery, useRecord, useStore } from '../replica/index.ts';
import { IconButton } from '../ui/button.tsx';
import { StatusIcon } from '../ui/icons.tsx';
import { Menu } from '../ui/menu.tsx';
import type { MenuOption } from '../ui/menu.tsx';
import { useActions } from './actions.ts';
import { Group } from './task-properties.tsx';

const NO_IDS: string[] = [];
const MAX_FOUND = 12;

export function Relations({ task }: { task: Task }) {
  const actions = useActions();
  const store = useStore();
  const workspace = store.workspaceOf('task', task.id);
  const thread = useRecord('thread', task.id);
  const [anchor, setAnchor] = useState<Element | null>(null);
  const find = useCallback(
    (query: string): MenuOption[] =>
      findTasks(store, query, Infinity)
        .filter(({ id }) => id !== task.id && store.workspaceOf('task', id) === workspace)
        .slice(0, MAX_FOUND)
        .map(({ id, title, key, statusKind }) => ({ id, label: title, hint: key ?? undefined, icon: <StatusIcon kind={statusKind} /> })),
    [store, task.id, workspace],
  );
  if (!thread) {
    return null;
  }
  return (
    <Group title="Relations">
      <RelationList label="Blocked by" taskIds={thread.blockedByIds} onRemove={(id) => actions.setBlockedBy(task.id, id, false)} />
      <RelationList label="Blocks" taskIds={thread.blockingIds} />
      <button
        type="button"
        onClick={(event) => setAnchor(event.currentTarget)}
        className="mx-2 inline-flex h-6 items-center gap-1 self-start rounded-full px-1.5 text-mini text-ink-faint hover:bg-active hover:text-ink"
      >
        <Plus size={13} /> Mark as blocked by
      </button>
      {anchor && (
        <Menu
          anchor={anchor}
          options={[]}
          optionsFor={find}
          placeholder="Search issues..."
          onChoose={(id) => actions.setBlockedBy(task.id, id, true)}
          onClose={() => setAnchor(null)}
        />
      )}
    </Group>
  );
}

function RelationList({ label, taskIds, onRemove }: { label: string; taskIds: string[]; onRemove?: (id: string) => void }) {
  const tasks = useQuery(['task'], (store) => taskIds.flatMap((id) => store.get('task', id) ?? []), [
    taskIds.length === 0 ? NO_IDS : taskIds,
  ]);
  if (tasks.length === 0) {
    return null;
  }
  return (
    <div className="mb-1">
      <div className="px-2 text-mini text-ink-faint">{label}</div>
      {tasks.map(({ id, title, statusKind }) => (
        <div key={id} className="group flex h-7 items-center gap-2 rounded-md px-2 hover:bg-active">
          <StatusIcon kind={statusKind} />
          <Link href={`/issue/${id}`} className="min-w-0 flex-1 truncate">
            {title}
          </Link>
          {onRemove && (
            <IconButton
              label="Remove relation"
              className="size-5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
              onClick={() => onRemove(id)}
            >
              <X size={12} />
            </IconButton>
          )}
        </div>
      ))}
    </div>
  );
}
