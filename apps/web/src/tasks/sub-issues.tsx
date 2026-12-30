import { isClosed } from '@vinyasa/core';
import { useLocation } from 'wouter';
import { TaskAssignee, TaskStatus } from '../lists/task-parts.tsx';
import { useQuery } from '../replica/index.ts';

export function SubIssues({ parentId }: { parentId: string }) {
  const [, navigate] = useLocation();
  const children = useQuery(
    ['task'],
    (store) => store.childrenOf(parentId).toSorted((left, right) => (left.createdAt < right.createdAt ? -1 : 1)),
    [parentId],
  );
  if (children.length === 0) {
    return null;
  }
  const done = children.filter(({ statusKind }) => isClosed(statusKind)).length;
  return (
    <section className="mt-6" aria-label="Sub-issues">
      <h2 className="mb-1 flex items-center gap-2 font-medium">
        Sub-issues
        <span className="font-normal text-ink-faint tabular-nums">
          {done}/{children.length}
        </span>
      </h2>
      <div className="divide-y divide-line/70 border-y border-line/70">
        {children.map((task) => (
          <div
            key={task.id}
            data-task-id={task.id}
            role="link"
            tabIndex={0}
            onKeyDown={(event) => event.key === 'Enter' && navigate(`/issue/${task.id}`)}
            onClick={() => navigate(`/issue/${task.id}`)}
            className="flex h-10 items-center gap-2 px-1.5 hover:bg-hover"
          >
            <TaskStatus task={task} projectId={null} />
            {task.key !== null && <span className="text-ink-faint">{task.key}</span>}
            <span data-title className="min-w-0 flex-1 truncate">
              {task.title}
            </span>
            <TaskAssignee task={task} />
          </div>
        ))}
      </div>
    </section>
  );
}
