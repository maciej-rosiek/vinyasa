import { ListFilter } from 'lucide-react';
import type { Task } from '@vinyasa/core';
import {
  NO_FILTER,
  conditionsIn,
  groupTasks,
  listContextOf,
  isDefaultDisplay,
  neighborsToward,
  searchTasks,
  tasksFrom,
  visibleTasks,
} from '@vinyasa/lists';
import type { Direction, Display, TaskGroup, TaskSource } from '@vinyasa/lists';
import type { ReactNode } from 'react';
import { useDeferredValue, useMemo, useState } from 'react';
import { useLocation } from 'wouter';
import { useQuery, useRecord } from '../replica/index.ts';
import { openComposer } from '../tasks/composer-state.ts';
import { useActions } from '../tasks/actions.ts';
import type { NewTask } from '../tasks/actions.ts';
import { useArrangement } from '../tasks/use-arrangement.ts';
import { useHasPullRequests } from '../reviews/code-account.ts';
import { useProviderPage } from '../shell/open-in-provider.tsx';
import { ScreenHeader } from '../shell/screen-header.tsx';
import { Button, IconButton } from '../ui/button.tsx';
import { useShortcuts } from '../ui/shortcuts.ts';
import { showToast } from '../ui/toasts.tsx';
import { useLatest } from '../ui/use-latest.ts';
import { columnsOf } from './columns.ts';
import { DisplayMenu } from './display-menu.tsx';
import { dropTasks, isArrangeable } from './drop.ts';
import { FilterBar } from './filter-bar.tsx';
import { AddFilterMenu } from './filter-menu.tsx';
import type { AddingFilter } from './filter-menu.tsx';
import { FoldButtons } from './fold-buttons.tsx';
import { SearchField, useListQuery } from './search-field.tsx';
import { SelectionBar } from './selection-bar.tsx';
import { shownFieldsOf } from './shown-fields.ts';
import { TaskBoard } from './task-board.tsx';
import { TaskList } from './task-list.tsx';
import type { TaskCollectionProps } from './task-list.tsx';
import { useSubIssues } from './use-sub-issues.ts';

const TASK_KINDS = ['task', 'project', 'user', 'label'] as const;

const PROJECT_KINDS = ['project'] as const;
const PULL_REQUEST_KINDS = ['project', 'pullRequest'] as const;

const NO_GROUPS: TaskGroup[] = [];

export interface TaskScreenProps {
  source: TaskSource;
  title: ReactNode;
  tabs?: ReactNode;
  extra?: ReactNode;
  display: Display;
  defaultDisplay: Display;
  onDisplay(change: Partial<Display>): void;
  onReset(): void;
}

export function TaskScreen({ source, title, tabs, extra, display, defaultDisplay, onDisplay, onReset }: TaskScreenProps) {
  const actions = useActions();
  const [, navigate] = useLocation();
  const [filterButton, setFilterButton] = useState<HTMLButtonElement | null>(null);
  const [adding, setAdding] = useState<AddingFilter | null>(null);
  const [isDisplaying, setDisplaying] = useState(false);
  const projectId = source.kind === 'project' ? source.projectId : null;
  const project = useRecord('project', projectId);
  const providerPage = useProviderPage('project', project);
  const hasPullRequests = useHasPullRequests();
  const context = useQuery(
    conditionsIn(display.filters).some(({ field }) => field === 'pullRequest') ? PULL_REQUEST_KINDS : PROJECT_KINDS,
    (store) => listContextOf(store, projectId, store.userIds, hasPullRequests),
    [projectId, hasPullRequests],
  );
  const [query, setQuery] = useListQuery();
  const wanted = useDeferredValue(query.trim());
  const { groups, listed, total, hiddenClosed, hasKeys, found } = useQuery(
    TASK_KINDS,
    (store) => {
      const all = tasksFrom(store, source, store.userIds);
      const visible = visibleTasks(all, display, context);
      const search = (tasks: Task[]) => (wanted === '' ? { tasks, found: null } : searchTasks(tasks, wanted, display, context, store));
      const result = search(visible.tasks);
      return {
        groups: groupTasks(result.tasks, display, context, store),
        listed: visible.tasks,
        total: all.length,
        hiddenClosed: search(visible.hiddenClosed).tasks.length,
        hasKeys: visible.tasks.some(({ key }) => key !== null),
        found: result.found,
      };
    },
    [source, display, context, wanted],
  );
  const { isLoading: isLoadingSubIssues } = useSubIssues(listed, query !== '' && display.subIssues !== 'hidden');
  const hasPriority = project === undefined || project.priorities.length > 0;
  const columns = useMemo(() => columnsOf(display, context, hasPriority), [display.columns, context, hasPriority]);

  const fields = useMemo(() => shownFieldsOf(display, context, hasPriority, hasKeys), [display, context, hasPriority, hasKeys]);

  function change(next: Partial<Display>): void {
    actions.remember('change the filters or the display', () => onDisplay(display));
    onDisplay(next);
  }

  function reset(): void {
    const undo = () => onDisplay(display);
    actions.remember('reset the display', undo);
    onReset();
    showToast({ title: 'Filters and display options are reset', action: { label: 'Undo', run: undo } });
  }

  useShortcuts({
    f: () => {
      const anchor = document.querySelector('[data-add-filter=top]') ?? filterButton;
      if (anchor) {
        setAdding({ anchor, place: { kind: 'top' } });
      }
    },
    'shift+v': () => setDisplaying(true),
    'mod+shift+b': () => change({ layout: display.layout === 'list' ? 'board' : 'list' }),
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
    display,
    projectId,
    fields,
    hasHeaders: display.groupBy !== 'none',
    found,
    onOpen: useLatest((id) => navigate(`/issue/${id}`)),
    onDrop: useLatest((dragged, target) =>
      dropTasks(actions, groups, display, projectId, dragged, target, () =>
        change({ groupBy: 'status', subGroupBy: 'none', orderBy: 'manual' }),
      ),
    ),
    onAdd: (group) => openComposer({ ...(projectId === null ? {} : { projectId }), ...defaultsOf(group) }),
  };
  const isEmpty = groups.every(({ tasks }) => tasks.length === 0);
  const showsColumns = display.layout === 'board' && groups.length > 0 && (!isEmpty || total === 0);

  return (
    <>
      <ScreenHeader title={title} providerPage={providerPage}>
        {extra}
        {display.layout !== 'board' && !isEmpty && (
          <FoldButtons groups={display.groupBy === 'none' ? NO_GROUPS : groups} isSearching={found !== null} />
        )}
        <SearchField query={query} isLoading={isLoadingSubIssues} onChange={setQuery} />
        <IconButton
          ref={setFilterButton}
          label="Filter"
          aria-pressed={display.filters.rules.length > 0}
          data-popover={adding ? '' : undefined}
          onClick={(event) => setAdding(adding ? null : { anchor: event.currentTarget, place: { kind: 'top' } })}
        >
          <ListFilter size={15} />
        </IconButton>
        <DisplayMenu
          display={display}
          context={context}
          hasPriority={hasPriority}
          isOpen={isDisplaying}
          isChanged={!isDefaultDisplay(display, defaultDisplay)}
          onOpenChange={setDisplaying}
          onChange={change}
          onReset={reset}
        />
      </ScreenHeader>
      {tabs}
      <FilterBar
        filter={display.filters}
        context={context}
        hiddenClosed={hiddenClosed}
        isSearching={wanted !== ''}
        onAdd={setAdding}
        onChange={change}
      />
      {adding && (
        <AddFilterMenu
          adding={adding}
          filter={display.filters}
          context={context}
          onChange={(filters) => change({ filters })}
          onClose={() => setAdding(null)}
        />
      )}
      <div className="relative min-h-0 flex-1">
        {isEmpty && !showsColumns ? (
          <Empty
            isLoading={project?.loaded === false}
            isFiltered={total > 0}
            search={wanted === '' ? null : { query: wanted, isLoading: isLoadingSubIssues, onClear: () => setQuery('') }}
            onClear={() => change({ filters: NO_FILTER, closed: 'all' })}
            onCreate={() => openComposer(projectId === null ? {} : { projectId })}
          />
        ) : display.layout === 'board' ? (
          <TaskBoard {...collection} />
        ) : (
          <TaskList
            key={display.layout}
            {...collection}
            table={display.layout === 'table' ? { columns, display, context, onDisplay: change } : null}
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
  search,
  onClear,
  onCreate,
}: {
  isLoading: boolean;
  isFiltered: boolean;
  search: { query: string; isLoading: boolean; onClear(): void } | null;
  onClear(): void;
  onCreate(): void;
}) {
  if (isLoading) {
    return <Notice message="Reading the issues of this project for the first time." />;
  }
  if (search) {
    return (
      <Notice message={search.isLoading ? 'Looking through the sub-issues...' : `Nothing in this list matches "${search.query}".`}>
        <Button onClick={search.onClear}>Clear the search</Button>
      </Notice>
    );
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
