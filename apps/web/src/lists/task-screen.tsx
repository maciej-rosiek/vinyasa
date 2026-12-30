import type { ReactNode } from 'react';
import { useMemo, useState } from 'react';
import { useLocation } from 'wouter';
import { useQuery, useRecord, useReplica } from '../replica/index.ts';
import { openComposer } from '../tasks/composer-state.ts';
import { useActions } from '../tasks/actions.ts';
import type { NewTask } from '../tasks/actions.ts';
import { neighborsToward } from '../tasks/arranging.ts';
import type { Direction } from '../tasks/arranging.ts';
import { useArrangement } from '../tasks/use-arrangement.ts';
import { ScreenHeader } from '../shell/screen-header.tsx';
import { Button } from '../ui/button.tsx';
import { useShortcuts } from '../ui/shortcuts.ts';
import { useLatest } from '../ui/use-latest.ts';
import { columnsOf } from './columns.ts';
import { DisplayMenu } from './display-menu.tsx';
import type { Display } from './display.ts';
import { isDefaultDisplay } from './display.ts';
import { dropTasks, isArrangeable } from './drop.ts';
import { FilterButton, FilterChips } from './filter-bar.tsx';
import { visibleTasks } from './filtering.ts';
import { groupTasks } from './grouping.ts';
import type { TaskGroup } from './grouping.ts';
import { propertiesIn } from './properties.ts';
import type { ListContext } from './properties.ts';
import { SelectionBar } from './selection-bar.tsx';
import { tasksFrom } from './source.ts';
import type { TaskSource } from './source.ts';
import { TaskBoard } from './task-board.tsx';
import { TaskList } from './task-list.tsx';
import type { TaskCollectionProps } from './task-list.tsx';

const TASK_KINDS = ['task', 'project', 'user', 'label'] as const;

export interface TaskScreenProps {
  source: TaskSource;
  title: ReactNode;
  tabs?: ReactNode;
  extra?: ReactNode;
  display: Display;
  defaultDisplay: Display;
  onDisplay(change: Partial<Display>): void;
}

export function TaskScreen({ source, title, tabs, extra, display, defaultDisplay, onDisplay }: TaskScreenProps) {
  const { session } = useReplica();
  const actions = useActions();
  const [, navigate] = useLocation();
  const [isFiltering, setFiltering] = useState(false);
  const projectId = source.kind === 'project' ? source.projectId : null;
  const project = useRecord('project', projectId);
  const context = useQuery(
    ['project'],
    (store): ListContext => ({ projectId, userId: session.userId, properties: propertiesIn(store, projectId) }),
    [projectId, session.userId],
  );
  const { groups, total } = useQuery(
    TASK_KINDS,
    (store) => {
      const all = tasksFrom(store, source, session.userId);
      return { groups: groupTasks(visibleTasks(all, display, context), display, context, store), total: all.length };
    },
    [source, display, context],
  );
  const hasPriority = project === undefined || project.priorities.length > 0;
  const columns = useMemo(() => columnsOf(display, projectId, hasPriority), [display.columns, projectId, hasPriority]);

  useShortcuts({
    f: () => setFiltering(true),
    'mod+shift+b': () => onDisplay({ layout: display.layout === 'list' ? 'board' : 'list' }),
  });

  const canArrange = isArrangeable(display, projectId);
  const arrangedIds = useMemo(() => (canArrange ? groups.flatMap(({ tasks }) => tasks.map(({ id }) => id)) : null), [canArrange, groups]);
  useArrangement(arrangedIds, (moved, direction) => moveWithinGroups(moved, direction));

  function moveWithinGroups(moved: string[], direction: Direction): void {
    for (const { value, tasks } of groups) {
      const ids = tasks.map(({ id }) => id);
      const own = moved.filter((id) => ids.includes(id));
      const neighbors = own.length === 0 ? null : neighborsToward(ids, own, direction);
      if (neighbors && projectId !== null && value.field === 'status') {
        actions.move(own, { projectId, statusId: value.status.id, ...neighbors });
      }
    }
  }

  const collection: TaskCollectionProps = {
    groups,
    projectId,
    hasPriority,
    hasHeaders: display.groupBy !== 'none',
    onOpen: useLatest((id) => navigate(`/issue/${id}`)),
    onDrop: useLatest((dragged, target) =>
      dropTasks(actions, groups, display, projectId, dragged, target, () => onDisplay({ groupBy: 'status', orderBy: 'manual' })),
    ),
    onAdd: (group) => openComposer({ ...(projectId === null ? {} : { projectId }), ...defaultsOf(group) }),
  };
  const isEmpty = groups.every(({ tasks }) => tasks.length === 0);
  const showsColumns = display.layout === 'board' && groups.length > 0;

  return (
    <>
      <ScreenHeader title={title} url={project?.url}>
        {extra}
        <FilterButton filters={display.filters} context={context} onChange={onDisplay} isOpen={isFiltering} onOpenChange={setFiltering} />
        <DisplayMenu
          display={display}
          context={context}
          isChanged={!isDefaultDisplay(display, defaultDisplay)}
          onChange={onDisplay}
          onReset={() => onDisplay(defaultDisplay)}
        />
      </ScreenHeader>
      {tabs}
      <FilterChips filters={display.filters} context={context} onChange={onDisplay} />
      <div className="relative min-h-0 flex-1">
        {isEmpty && !showsColumns ? (
          <Empty
            isLoading={project?.loaded === false}
            isFiltered={total > 0}
            onClear={() => onDisplay({ filters: [], closed: 'all' })}
            onCreate={() => openComposer(projectId === null ? {} : { projectId })}
          />
        ) : display.layout === 'board' ? (
          <TaskBoard {...collection} />
        ) : (
          <TaskList
            key={display.layout}
            {...collection}
            table={display.layout === 'table' ? { columns, display, context, onDisplay } : null}
          />
        )}
        <SelectionBar />
      </div>
    </>
  );
}

function defaultsOf({ value }: TaskGroup): Partial<NewTask> {
  switch (value.field) {
    case 'status':
      return { statusId: value.status.id };
    case 'assignee':
      return { assigneeId: value.userId };
    case 'priority':
      return { priority: value.priority };
    case 'project':
      return { projectId: value.projectId };
    case 'label':
      return { labelIds: value.labelId === null ? [] : [value.labelId] };
    default:
      return {};
  }
}

function Empty({
  isLoading,
  isFiltered,
  onClear,
  onCreate,
}: {
  isLoading: boolean;
  isFiltered: boolean;
  onClear(): void;
  onCreate(): void;
}) {
  if (isLoading) {
    return <Notice message="Reading the issues of this project for the first time." />;
  }
  return isFiltered ? (
    <Notice message="No issues match the filters and display options.">
      <Button onClick={onClear}>Show all issues</Button>
    </Notice>
  ) : (
    <Notice message="No issues here yet.">
      <Button onClick={onCreate}>Create an issue</Button>
    </Notice>
  );
}

export function Notice({ message, children }: { message: string; children?: ReactNode }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 text-ink-muted">
      <p>{message}</p>
      {children}
    </div>
  );
}
