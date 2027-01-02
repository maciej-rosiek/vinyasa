import type { McpServer } from '@modelcontextprotocol/server';
import { projectIdOfSource, textOf } from '@vinyasa/core';
import type { Task, View } from '@vinyasa/core';
import {
  KIND_ORDER,
  MAX_DEPTH,
  PRIORITY_LABEL,
  byName,
  defaultDisplayOf,
  findTasks,
  groupTasks,
  listContextOf,
  hasListedAncestor,
  parseDisplay,
  rangeOf,
  sortedChildren,
  sourceFrom,
  tasksFrom,
  visibleTasks,
} from '@vinyasa/lists';
import type { Condition, Display, TaskGroup, TaskSource } from '@vinyasa/lists';
import { z } from 'zod';
import { toMarkdown } from '../markdown.ts';
import { filledFields, pullRequestOf, summaryOf, withoutEmpty } from './present.ts';
import { answering } from './results.ts';
import { ToolProblem, named } from './workbench.ts';
import type { Workbench } from './workbench.ts';

const MAX_COMMENTS = 50;
const MAX_PARENTS_PER_LOAD = 50;
const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;

export const issueReference = z.string().min(1).max(500).describe('The id, the key (for example ENG-12) or the URL of an issue');
export const projectReference = z.string().min(1).max(500).describe('The id or the name of a project');
const limit = (most: number, usual: number) => z.number().int().min(1).max(most).default(usual);

const listInput = z.object({
  view: z.string().optional().describe('A saved view, by id or name. Its filter, grouping and order apply'),
  project: projectReference.optional(),
  mine: z.enum(['assigned', 'created', 'subscribed']).optional().describe('The issues of the person you work for'),
  search: z.string().max(200).optional().describe('Words in the title or key'),
  status: z
    .array(z.string())
    .max(20)
    .optional()
    .describe(
      'Names of statuses of the project, or: open, closed. Outside of a project: open, closed, triage, backlog, unstarted, started, completed, canceled',
    ),
  assignee: z.string().optional().describe('A name, an email address, "me" or "none"'),
  label: z.string().optional(),
  priority: z.enum(['urgent', 'high', 'medium', 'low', 'none']).optional(),
  dueUntil: z.iso.date().optional().describe('Only issues that are due on this day or earlier'),
  includeClosed: z.boolean().default(false).describe('Also show completed issues that the list would hide'),
  includeSubIssues: z.boolean().default(false).describe('Show the whole tree of sub-issues below each issue, in order'),
  limit: limit(200, 100),
  offset: z.number().int().min(0).default(0),
});

type ListInput = z.output<typeof listInput>;

export function addReadingTools(server: McpServer, bench: Workbench): void {
  const { records, origin } = bench;

  server.registerTool(
    'search_issues',
    {
      title: 'Search issues',
      description: 'Finds issues in all projects by words in the title or by key. Also finds old completed ones.',
      inputSchema: z.object({ query: z.string().trim().min(1).max(200), limit: limit(50, 20) }),
      annotations: READ_ONLY,
    },
    ({ query, limit: most }) =>
      answering(async () => {
        const known = findTasks(records, query, most);
        const remote = await bench.search(query);
        const knownIds = new Set(known.map(({ id }) => id));
        const others = remote.filter(({ id }) => !knownIds.has(id)).map(({ id, title }) => summaryById(id) ?? { id, title });
        return { issues: [...known.map((task) => summaryOf(records, task)), ...others].slice(0, most) };
      }),
  );

  server.registerTool(
    'get_issue',
    {
      title: 'Read an issue',
      description:
        'Everything about one issue: description, fields, comments, sub-issues in their order, blockers, attachments and the pull requests that the person can see.',
      inputSchema: z.object({ issue: issueReference }),
      annotations: READ_ONLY,
    },
    ({ issue }) =>
      answering(async () => {
        const { id } = await bench.task(issue);
        const lines = await bench.openTask(id);
        await records.refresh();
        const task = records.get('task', id);
        if (!task) {
          throw new ToolProblem(`The issue "${issue}" does not exist any more`);
        }
        const description = lines.find((line) => line.kind === 'description')?.data;
        const thread = lines.find((line) => line.kind === 'thread')?.data;
        const comments = (thread?.activities ?? []).filter(({ kind }) => kind === 'comment');
        const related = (ids: string[] = []) => ids.map((relatedId) => summaryById(relatedId) ?? { id: relatedId });
        return withoutEmpty({
          ...summaryOf(records, task),
          parent: task.parentId === null ? undefined : (summaryById(task.parentId) ?? { id: task.parentId }),
          createdBy: task.creatorId === null ? undefined : records.get('user', task.creatorId)?.name,
          createdAt: task.createdAt,
          updatedAt: task.updatedAt,
          completedAt: task.completedAt,
          url: `${origin}/issue/${task.id}`,
          trackerUrl: task.url === '' ? undefined : task.url,
          fields: filledFields(records, task),
          description: description ? toMarkdown(description.body) : '',
          descriptionIsReadOnly: description?.editable === false ? true : undefined,
          subIssues: sortedChildren(records, task.id).map((child) => summaryOf(records, child)),
          pullRequests: records.pullRequestsOf(task.id).map(pullRequestOf),
          blockedBy: related(thread?.blockedByIds),
          blocks: related(thread?.blockingIds),
          attachments: (thread?.attachments ?? []).map(({ name }) => name),
          olderComments: comments.length > MAX_COMMENTS ? comments.length - MAX_COMMENTS : undefined,
          comments: comments
            .slice(-MAX_COMMENTS)
            .map(({ authorName, createdAt, body }) => ({ author: authorName, at: createdAt, text: toMarkdown(body) || textOf(body) })),
        });
      }),
  );

  server.registerTool(
    'list_issues',
    {
      title: 'List issues',
      description:
        'The issues of a saved view, of a project or of the person, in the order and the groups that people see. Choose one of view, project and mine, and narrow it with the other parameters. Without one of them it lists all known issues.',
      inputSchema: listInput,
      annotations: READ_ONLY,
    },
    (input) => answering(() => listIssues(bench, input)),
  );

  server.registerTool(
    'list_views',
    {
      title: 'List saved views',
      description: 'The saved views of the person and the views that colleagues share. Read one with list_issues.',
      inputSchema: z.object({}),
      annotations: READ_ONLY,
    },
    () =>
      answering(async () => ({
        views: records
          .all('view')
          .toSorted(byName)
          .map(({ id, name, source, sharing, ownerId }) => {
            const projectId = projectIdOfSource(source);
            return withoutEmpty({
              id,
              name,
              shows: projectId === null ? source : (records.get('project', projectId)?.name ?? projectId),
              isShared: sharing !== undefined,
              owner: ownerId === undefined ? undefined : records.get('user', ownerId)?.name,
            });
          }),
      })),
  );

  server.registerTool(
    'list_projects',
    {
      title: 'List projects',
      description: 'The projects that the person can see. Read the statuses and fields of one with get_project.',
      inputSchema: z.object({ search: z.string().max(200).optional(), limit: limit(200, 50) }),
      annotations: READ_ONLY,
    },
    ({ search, limit: most }) =>
      answering(async () => {
        const wanted = search?.trim().toLowerCase() ?? '';
        const isOwn = ({ memberIds, ownerId }: { memberIds: string[]; ownerId: string | null }) =>
          [ownerId ?? '', ...memberIds].some((id) => bench.userIds.has(id));
        const found = records.all('project').filter(({ name }) => name.toLowerCase().includes(wanted));
        const ordered = found.toSorted((left, right) => Number(isOwn(right)) - Number(isOwn(left)) || byName(left, right));
        return {
          total: found.length,
          projects: ordered.slice(0, most).map((project) =>
            withoutEmpty({
              id: project.id,
              name: project.name,
              team: project.teamId === null ? undefined : records.get('team', project.teamId)?.name,
              workspace: bench.workspaceName(bench.workspaceOf(project.id)),
              isMember: isOwn(project),
              due: project.dueOn,
            }),
          ),
        };
      }),
  );

  server.registerTool(
    'get_project',
    {
      title: 'Read a project',
      description:
        'The statuses in their order, the priorities and the fields with their options. Read it before you create or change issues.',
      inputSchema: z.object({ project: projectReference }),
      annotations: READ_ONLY,
    },
    ({ project: reference }) =>
      answering(async () => {
        const project = await bench.project(reference);
        return withoutEmpty({
          id: project.id,
          name: project.name,
          owner: project.ownerId === null ? undefined : records.get('user', project.ownerId)?.name,
          start: project.startOn,
          due: project.dueOn,
          health: project.health,
          trackerUrl: project.url === '' ? undefined : project.url,
          workspace: bench.workspaceName(bench.workspaceOf(project.id)),
          statuses: project.statuses.map(({ name, kind }) => ({ name, kind })),
          statusesAreCalled: project.statusLabel,
          priorities: project.priorities.map((priority) => PRIORITY_LABEL[priority]),
          hasEstimate: project.hasEstimate,
          fields: project.properties.map(({ name, type, options }) =>
            withoutEmpty({ name, type, options: options.map((option) => option.name) }),
          ),
        });
      }),
  );

  server.registerTool(
    'find_people',
    {
      title: 'Find people',
      description: 'People of the workspaces by name or email address, with the ids for mentions.',
      inputSchema: z.object({ search: z.string().max(200).default(''), limit: limit(100, 20) }),
      annotations: READ_ONLY,
    },
    ({ search, limit: most }) =>
      answering(async () => {
        const wanted = search.trim().toLowerCase();
        const people = records.all('user').filter(({ name, email }) => `${name} ${email ?? ''}`.toLowerCase().includes(wanted));
        return {
          me: [...bench.userIds],
          people: people
            .toSorted(byName)
            .slice(0, most)
            .map(({ id, name, email }) => withoutEmpty({ id, name, email })),
        };
      }),
  );

  server.registerTool(
    'find_labels',
    {
      title: 'Find labels',
      description: 'Labels of the workspaces by name.',
      inputSchema: z.object({ search: z.string().max(200).default(''), limit: limit(200, 50) }),
      annotations: READ_ONLY,
    },
    ({ search, limit: most }) =>
      answering(async () => {
        const wanted = search.trim().toLowerCase();
        const labels = records.all('label').filter(({ name }) => name.toLowerCase().includes(wanted));
        return {
          total: labels.length,
          labels: labels
            .toSorted(byName)
            .slice(0, most)
            .map(({ name }) => name),
        };
      }),
  );

  function summaryById(id: string) {
    const task = records.get('task', id);
    return task && summaryOf(records, task);
  }
}

async function listIssues(bench: Workbench, input: ListInput) {
  const { records, userIds } = bench;
  const { source, display, view } = await chosenList(bench, input);
  const projectId = source.kind === 'project' ? source.projectId : null;
  const context = listContextOf(records, projectId, userIds, true);
  const shown = input.includeClosed || input.status !== undefined ? { ...display, closed: 'all' as const } : display;
  const conditions = conditionsOf(bench, input, projectId);
  const listed = visibleTasks(tasksFrom(records, source, userIds), shown, context);
  const narrowed = visibleTasks(listed.tasks, { ...shown, closed: 'all', filters: { match: 'all', rules: conditions } }, context).tasks;
  const wanted = input.search?.trim() ?? '';
  const matching = wanted === '' ? narrowed : matchingTasks(bench, narrowed, wanted);
  const isNested = display.subIssues === 'nested' && display.layout !== 'board';
  const groups = groupTasks(matching, { ...display, emptyGroups: false }, context, records)
    .flatMap((group) =>
      group.subgroups.length === 0
        ? [{ name: group.label, group }]
        : group.subgroups.map((subgroup) => ({ name: `${group.label} / ${subgroup.label}`, group: subgroup })),
    )
    .map(({ name, group }) => ({ name, group, tasks: isNested ? withoutListedChildren(bench, group) : group.tasks }));
  const rows = groups.flatMap(({ name, group, tasks }) => tasks.map((task) => ({ name, groupId: group.id, task })));
  const page = rows.slice(input.offset, input.offset + input.limit);
  if (input.includeSubIssues) {
    await loadTrees(
      bench,
      page.map(({ task }) => task),
    );
  }
  const present = (task: Task, depth: number): Record<string, unknown> => {
    const summary = summaryOf(records, records.get('task', task.id) ?? task, projectId ?? undefined);
    if (!input.includeSubIssues || depth >= MAX_DEPTH || task.childCount === 0) {
      return summary;
    }
    return { ...summary, subIssues: sortedChildren(records, task.id).map((child) => present(child, depth + 1)) };
  };
  const next = input.offset + page.length;
  return withoutEmpty({
    view: view?.name,
    total: rows.length,
    nextOffset: next < rows.length ? next : undefined,
    hiddenClosed: listed.hiddenClosed.length === 0 ? undefined : listed.hiddenClosed.length,
    groups: [...Map.groupBy(page, ({ groupId }) => groupId).values()].map((own) => ({
      group: own[0]?.name,
      issues: own.map(({ task }) => present(task, 0)),
    })),
  });
}

async function chosenList(
  bench: Workbench,
  { view: viewReference, project, mine }: ListInput,
): Promise<{ source: TaskSource; display: Display; view: View | null }> {
  if ([viewReference, project, mine].filter((choice) => choice !== undefined).length > 1) {
    throw new ToolProblem('Choose only one of view, project and mine');
  }
  const { records } = bench;
  if (viewReference !== undefined) {
    const view = records.get('view', viewReference) ?? named(records.all('view'), viewReference, 'view');
    const source = sourceFrom(view.source);
    if (source.kind === 'project') {
      await bench.project(source.projectId);
    } else {
      await bench.catchUpAssigned();
      await records.refresh();
    }
    return { source, display: parseDisplay(view.display, defaultDisplayOf(source)), view };
  }
  if (project !== undefined) {
    const { id } = await bench.project(project);
    const source: TaskSource = { kind: 'project', projectId: id };
    return { source, display: defaultDisplayOf(source), view: null };
  }
  await bench.catchUpAssigned();
  await records.refresh();
  const source: TaskSource = mine === undefined ? { kind: 'all' } : { kind: 'mine', tab: mine };
  return { source, display: { ...defaultDisplayOf(source), subIssues: 'flat' }, view: null };
}

function conditionsOf(bench: Workbench, { status, assignee, label, priority, dueUntil }: ListInput, projectId: string | null): Condition[] {
  const is = (field: Condition['field'], values: string[]): Condition => ({ field, operator: 'is', values });
  const statusValue = (name: string) => {
    if (name === 'open' || name === 'closed') {
      return name;
    }
    if (projectId === null && KIND_ORDER.some((kind) => kind === name)) {
      return name;
    }
    if (projectId !== null) {
      return bench.status(projectId, name).id;
    }
    throw new ToolProblem('Outside of a project, status can only be open, closed, ' + KIND_ORDER.join(', '));
  };
  const personIds = (reference: string) =>
    reference.toLowerCase() === 'me' ? [...bench.userIds] : [reference === 'none' ? 'none' : bench.user(reference).id];
  return [
    ...(status === undefined ? [] : [is('status', status.map(statusValue))]),
    ...(assignee === undefined ? [] : [is('assignee', personIds(assignee))]),
    ...(label === undefined ? [] : [is('label', [bench.label(label).id])]),
    ...(priority === undefined ? [] : [is('priority', [String(PRIORITY_NUMBER[priority])])]),
    ...(dueUntil === undefined ? [] : [is('due', [rangeOf({ from: '0000-01-01', to: dueUntil })])]),
  ];
}

export const PRIORITY_NUMBER = { none: 0, urgent: 1, high: 2, medium: 3, low: 4 } as const;

function matchingTasks({ records }: Workbench, tasks: Task[], query: string): Task[] {
  const found = new Set(findTasks(records, query, Infinity).map(({ id }) => id));
  return tasks.filter(({ id }) => found.has(id));
}

function withoutListedChildren({ records }: Workbench, { tasks }: TaskGroup): Task[] {
  const listedIds = new Set(tasks.map(({ id }) => id));
  return tasks.filter((task) => !hasListedAncestor(records, task, listedIds));
}

async function loadTrees(bench: Workbench, roots: Task[]): Promise<void> {
  const { records } = bench;
  let level = roots;
  for (let depth = 0; depth < MAX_DEPTH && level.length > 0; depth += 1) {
    const incomplete = level.filter(({ id, childCount }) => records.childrenOf(id).length < childCount).map(({ id }) => id);
    for (let start = 0; start < incomplete.length; start += MAX_PARENTS_PER_LOAD) {
      await bench.loadSubIssues(incomplete.slice(start, start + MAX_PARENTS_PER_LOAD));
    }
    if (incomplete.length > 0) {
      await records.refresh();
    }
    level = level.flatMap(({ id }) => records.childrenOf(id));
  }
}
