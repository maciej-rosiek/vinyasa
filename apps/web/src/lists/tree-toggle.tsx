import type { Task } from '@vinyasa/core';
import { ChevronRight } from 'lucide-react';
import { useEffect } from 'react';
import { useReplica } from '../replica/index.ts';
import { SubtaskCount } from './task-parts.tsx';
import { markLoaded } from './trees.ts';
import type { Branch } from './trees.ts';

const INDENT_PX = 22;

export interface TreePlace {
  toggleId: string;
  depth: number;
  branch: Branch | null;
  isLoading: boolean;
  hasToggles: boolean;
  isDimmed: boolean;
  onToggle(toggleId: string): void;
}

export function TreeToggle({
  task,
  toggleId,
  depth,
  branch,
  isLoading,
  hasToggles,
  onToggle,
}: Omit<TreePlace, 'isDimmed'> & { task: Task }) {
  const replica = useReplica();
  useEffect(() => {
    if (isLoading) {
      void replica
        .openTask(task.id)
        .catch(() => undefined)
        .finally(() => markLoaded(task.id));
    }
  }, [replica, task.id, isLoading]);
  if (!hasToggles) {
    return null;
  }
  return (
    <span className="flex shrink-0 justify-end" style={{ width: 20 + depth * INDENT_PX }}>
      {branch !== null && (
        <button
          type="button"
          tabIndex={-1}
          aria-expanded={branch === 'expanded'}
          aria-label={branch === 'expanded' ? 'Hide the sub-issues' : 'Show the sub-issues'}
          title={branch === 'expanded' ? 'Hide the sub-issues' : 'Show the sub-issues'}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            onToggle(toggleId);
          }}
          className="flex size-5 items-center justify-center rounded text-ink-faint hover:bg-active hover:text-ink"
        >
          <ChevronRight
            size={13}
            className={`transition-transform duration-100 ${branch === 'expanded' ? 'rotate-90' : ''} ${isLoading ? 'animate-pulse' : ''}`}
          />
        </button>
      )}
    </span>
  );
}

export function TreeCount({ task, toggleId, branch, onToggle }: { task: Task } & Pick<TreePlace, 'toggleId' | 'branch' | 'onToggle'>) {
  if (task.childCount === 0) {
    return null;
  }
  return branch === null ? (
    <SubtaskCount count={task.childCount} />
  ) : (
    <button
      type="button"
      tabIndex={-1}
      aria-label={`${task.childCount} sub-issues`}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        onToggle(toggleId);
      }}
      className="flex shrink-0 rounded-full hover:bg-active"
    >
      <SubtaskCount count={task.childCount} />
    </button>
  );
}
