import type { McpServer } from '@modelcontextprotocol/server';
import { richDocument } from '@vinyasa/core';
import type { Command, CommandOf, Property, PropertyValue, RichNode, Task } from '@vinyasa/core';
import { primaryProjectId, statusOf } from '@vinyasa/lists';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { fromMarkdown, survivesMarkdown } from '../markdown.ts';
import { moveInput, moveIssues } from './arranging.ts';
import { PRIORITY_NUMBER, issueReference, projectReference } from './reading.ts';
import { summaryOf } from './present.ts';
import { answering, problemOf } from './results.ts';
import { ToolProblem, named } from './workbench.ts';
import type { Workbench } from './workbench.ts';

const CHANGE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;
const OVERWRITE = { readOnlyHint: false, destructiveHint: true, openWorldHint: false } as const;
const MARKDOWN = 'Markdown. Mention a person with [@Name](mention:user:<id>), the id is in find_people';
const MAX_TEXT = 60_000;

type TaskChanges = CommandOf<'updateTask'>['changes'];

const title = z.string().trim().min(1).max(1024);
const priority = z.enum(['urgent', 'high', 'medium', 'low', 'none']);
const person = z.string().min(1).describe('A name, an email address, an id or "me"');
const fieldValue = z.union([z.string(), z.number(), z.array(z.string()), z.null()]);
const fields = z.record(z.string(), fieldValue).describe('Fields of the project by name. Options and people by name. null clears a field');
const texts = z.array(z.string().min(1)).max(20);

const newIssue = z.object({
  title,
  ref: z.string().min(1).max(50).optional().describe('A name for this issue in this call, so that later ones can use it as their parent'),
  parent: z
    .string()
    .min(1)
    .max(500)
    .optional()
    .describe('Makes it a sub-issue: the ref of an earlier issue in this call, or an existing issue'),
  project: projectReference.optional().describe('Not needed for a sub-issue'),
  status: z.string().optional(),
  description: z.string().max(MAX_TEXT).optional().describe(MARKDOWN),
  assignee: person.optional(),
  priority: priority.optional(),
  estimate: z.number().optional(),
  start: z.iso.date().optional(),
  due: z.iso.date().optional(),
  labels: texts.optional(),
  fields: fields.optional(),
});

const changes = z.object({
  title: title.optional(),
  description: z.string().max(MAX_TEXT).optional().describe(`Replaces the whole description. ${MARKDOWN}`),
  appendToDescription: z.string().max(MAX_TEXT).optional().describe(`Adds to the end and keeps the rest. ${MARKDOWN}`),
  status: z.string().optional().describe('The name of a status in the project of the issue'),
  assignee: person.nullable().optional(),
  priority: priority.optional(),
  estimate: z.number().nullable().optional(),
  start: z.iso.date().nullable().optional(),
  due: z.iso.date().nullable().optional(),
  addLabels: texts.optional(),
  removeLabels: texts.optional(),
  fields: fields.optional(),
  addBlockedBy: z.array(issueReference).max(20).optional().describe('Issues that must be done first'),
  removeBlockedBy: z.array(issueReference).max(20).optional(),
  removeFromProjects: z.array(projectReference).max(20).optional(),
});

type NewIssue = z.output<typeof newIssue>;
type Changes = z.output<typeof changes>;

export function addWritingTools(server: McpServer, bench: Workbench): void {
  const { records } = bench;
  const summaries = async (ids: string[]) => {
    await records.refresh();
    return ids.flatMap((id) => {
      const task = records.get('task', id);
      return task ? [summaryOf(records, task)] : [];
    });
  };

  server.registerTool(
    'create_issues',
    {
      title: 'Create issues',
      description:
        'Creates one or several issues in the given order, also a whole tree: give an issue a ref, and use it as the parent of the next ones.',
      inputSchema: z.object({ issues: z.array(newIssue).min(1).max(50) }),
      annotations: CHANGE,
    },
    ({ issues }) =>
      answering(async () => {
        const { created, problems } = await createIssues(bench, issues);
        return { created: await summaries(created), ...(problems.length > 0 ? { problems } : {}) };
      }),
  );

  server.registerTool(
    'update_issues',
    {
      title: 'Change issues',
      description:
        'Changes the given fields of one or several issues and leaves everything else as it is. Use move_issues to change the order, the parent or the project.',
      inputSchema: z.object({ issues: z.array(issueReference).min(1).max(50), changes }),
      annotations: OVERWRITE,
    },
    ({ issues, changes: wanted }) =>
      answering(async () => {
        const tasks = await bench.tasks(issues);
        if (tasks.length > 1 && (wanted.title !== undefined || wanted.description !== undefined)) {
          throw new ToolProblem('Change the title or the description of one issue at a time');
        }
        const problems: { issue: string; problem: string }[] = [];
        for (const task of tasks) {
          try {
            await updateIssue(bench, task, wanted);
          } catch (error) {
            problems.push({ issue: task.id, problem: problemOf(error) });
          }
        }
        return { issues: await summaries(tasks.map(({ id }) => id)), ...(problems.length > 0 ? { problems } : {}) };
      }),
  );

  server.registerTool(
    'move_issues',
    {
      title: 'Move and reorder issues',
      description:
        'Changes the order of issues or sub-issues, makes issues sub-issues of another one, takes sub-issues out of their parent, or puts issues into a project or status. To sort all sub-issues of an issue, pass all of them in the wanted order with position "top".',
      inputSchema: moveInput,
      annotations: CHANGE,
    },
    (input) => answering(async () => ({ moved: await summaries(await moveIssues(bench, input)) })),
  );

  server.registerTool(
    'add_comment',
    {
      title: 'Comment on an issue',
      description: 'Adds a comment in the name of the person. The followers of the issue get a notification.',
      inputSchema: z.object({ issue: issueReference, text: z.string().trim().min(1).max(MAX_TEXT).describe(MARKDOWN) }),
      annotations: CHANGE,
    },
    ({ issue, text }) =>
      answering(async () => {
        const task = await bench.task(issue);
        await bench.run(
          { type: 'addComment', taskId: task.id, commentId: `new-${randomUUID()}`, body: fromMarkdown(text) },
          'commented',
          task,
        );
        return { commented: task.id };
      }),
  );
}

async function createIssues(
  bench: Workbench,
  issues: NewIssue[],
): Promise<{ created: string[]; problems: { title: string; problem: string }[] }> {
  const idByRef = new Map<string, string>();
  const lastIn = new Map<string, string>();
  const created: string[] = [];
  const problems: { title: string; problem: string }[] = [];
  for (const issue of issues) {
    let id: string | null = null;
    try {
      const parentId = issue.parent === undefined ? null : (idByRef.get(issue.parent) ?? (await bench.task(issue.parent)).id);
      id = await createIssue(bench, issue, parentId);
      created.push(id);
      if (issue.ref !== undefined) {
        idByRef.set(issue.ref, id);
      }
      await bench.records.refresh();
      await keepOrder(bench, id, lastIn);
      await fillIssue(bench, id, issue);
    } catch (error) {
      problems.push({ title: issue.title, problem: id === null ? problemOf(error) : `It was created, but: ${problemOf(error)}` });
    }
  }
  return { created, problems };
}

async function createIssue(bench: Workbench, issue: NewIssue, parentId: string | null): Promise<string> {
  const project = issue.project === undefined ? null : await bench.project(issue.project);
  const statuses = project?.statuses ?? [];
  const usual = statuses.find(({ kind }) => kind === 'unstarted') ?? statuses.find(({ kind }) => kind === 'backlog') ?? statuses[0];
  const status = project && issue.status !== undefined ? bench.status(project.id, issue.status) : usual;
  const workspace = bench.workspaceFor(project?.id ?? null, parentId);
  const id = await bench.run(
    {
      type: 'createTask',
      taskId: `new-${randomUUID()}`,
      projectId: project?.id ?? null,
      statusId: status?.id ?? null,
      parentId,
      title: issue.title,
      description: issue.description === undefined ? null : fromMarkdown(issue.description),
      assigneeId: issue.assignee === undefined ? null : bench.user(issue.assignee, workspace).id,
      priority: project && issue.priority !== undefined ? PRIORITY_NUMBER[issue.priority] : 0,
      estimate: project ? (issue.estimate ?? null) : null,
      dueOn: issue.due ?? null,
      labelIds: (issue.labels ?? []).map((label) => bench.label(label, workspace).id),
    },
    'created it',
    { id: '', title: issue.title },
  );
  if (id === null) {
    throw new ToolProblem('The tracker did not confirm the new issue');
  }
  return id;
}

async function keepOrder(bench: Workbench, id: string, lastIn: Map<string, string>): Promise<void> {
  const task = bench.records.get('task', id);
  if (!task) {
    return;
  }
  const projectId = primaryProjectId(task);
  const place = task.parentId ?? `${projectId}/${statusOf(task).id}`;
  const afterId = lastIn.get(place);
  lastIn.set(place, id);
  if (afterId === undefined) {
    return;
  }
  const command: Command | null =
    task.parentId !== null
      ? { type: 'placeSubIssue', taskId: id, parentId: task.parentId, beforeId: null, afterId }
      : projectId !== null
        ? { type: 'placeTask', taskId: id, projectId, statusId: statusOf(task).id, beforeId: null, afterId }
        : null;
  if (command) {
    await bench.run(command, 'put it in order', task);
  }
}

async function fillIssue(bench: Workbench, id: string, issue: NewIssue): Promise<void> {
  const hasProject = issue.project !== undefined;
  const rest: Changes = {
    start: issue.start,
    due: issue.start === undefined ? undefined : issue.due,
    fields: issue.fields,
    priority: hasProject ? undefined : issue.priority,
    estimate: hasProject ? undefined : issue.estimate,
    status: hasProject ? undefined : issue.status,
  };
  const task = bench.records.get('task', id);
  if (task && Object.values(rest).some((value) => value !== undefined)) {
    await updateIssue(bench, task, rest);
  }
}

async function updateIssue(bench: Workbench, task: Task, wanted: Changes): Promise<void> {
  const { id: taskId } = task;
  const values = taskChangesOf(bench, task, wanted);
  if (Object.keys(values).length > 0) {
    await bench.run({ type: 'updateTask', taskId, changes: values }, 'changed', task, changedNames(wanted).join(', '));
  }
  if (wanted.status !== undefined) {
    const projectId = primaryProjectId(task);
    if (projectId !== null) {
      await bench.project(projectId);
    }
    const status = bench.status(projectId, wanted.status);
    if (status.id !== statusOf(task, projectId).id) {
      const command: Command = { type: 'placeTask', taskId, projectId, statusId: status.id, beforeId: null, afterId: null };
      await bench.run(command, 'changed the status to', task, status.name);
    }
  }
  if (wanted.description !== undefined || wanted.appendToDescription !== undefined) {
    await bench.run({ type: 'describeTask', taskId, body: await descriptionOf(bench, taskId, wanted) }, 'changed the description', task);
  }
  for (const [names, on] of [[wanted.addLabels, true] as const, [wanted.removeLabels, false] as const]) {
    for (const label of (names ?? []).map((name) => bench.label(name, bench.workspaceOfTask(task)))) {
      if (task.labelIds.includes(label.id) !== on) {
        await bench.run(
          { type: 'setLabel', taskId, labelId: label.id, on },
          on ? 'added the label' : 'removed the label',
          task,
          label.name,
        );
      }
    }
  }
  for (const [references, on] of [[wanted.addBlockedBy, true] as const, [wanted.removeBlockedBy, false] as const]) {
    for (const blocker of await bench.tasks(references ?? [])) {
      const action = on ? 'marked it as blocked by' : 'removed the blocker';
      await bench.run({ type: 'setBlockedBy', taskId, blockerId: blocker.id, on }, action, task, `"${blocker.title}"`);
    }
  }
  for (const reference of wanted.removeFromProjects ?? []) {
    const project = await bench.project(reference);
    await bench.run({ type: 'removeFromProject', taskId, projectId: project.id }, 'removed it from', task, project.name);
  }
}

function taskChangesOf(bench: Workbench, task: Task, wanted: Changes): TaskChanges {
  const workspace = bench.workspaceOfTask(task);
  const properties = Object.entries(wanted.fields ?? {}).map(([name, value]): [string, PropertyValue] => {
    const property = bench.field(task, name);
    return [property.id, propertyValueOf(property, value, (reference) => bench.user(reference, workspace).id)];
  });
  return {
    ...(wanted.title === undefined ? {} : { title: wanted.title }),
    ...(wanted.assignee === undefined ? {} : { assigneeId: wanted.assignee === null ? null : bench.user(wanted.assignee, workspace).id }),
    ...(wanted.priority === undefined ? {} : { priority: PRIORITY_NUMBER[wanted.priority] }),
    ...(wanted.estimate === undefined ? {} : { estimate: wanted.estimate }),
    ...(wanted.start === undefined ? {} : { startOn: wanted.start }),
    ...(wanted.due === undefined ? {} : { dueOn: wanted.due }),
    ...(properties.length === 0 ? {} : { properties: Object.fromEntries(properties) }),
  };
}

function changedNames({ title: name, assignee, priority: level, estimate, start, due, fields: own }: Changes): string[] {
  const known = {
    'the title': name,
    'the assignee': assignee,
    'the priority': level,
    'the estimate': estimate,
    'the start date': start,
    'the due date': due,
  };
  return [...Object.entries(known).flatMap(([label, value]) => (value === undefined ? [] : [label])), ...Object.keys(own ?? {})];
}

function propertyValueOf({ name, type, options }: Property, value: PropertyValue, userIdOf: (reference: string) => string): PropertyValue {
  if (value === null) {
    return type === 'multiSelect' || type === 'people' ? [] : null;
  }
  const many = Array.isArray(value) ? value : [String(value)];
  switch (type) {
    case 'select':
      if (many.length !== 1) {
        throw new ToolProblem(`The field "${name}" takes one value`);
      }
      return optionId(options, many[0] ?? '', name);
    case 'multiSelect':
      return many.map((option) => optionId(options, option, name));
    case 'people':
      return many.map(userIdOf);
    case 'number':
      if (Array.isArray(value) || !Number.isFinite(Number(value))) {
        throw new ToolProblem(`The field "${name}" takes a number`);
      }
      return Number(value);
    case 'date':
      if (!z.iso.date().safeParse(value).success) {
        throw new ToolProblem(`The field "${name}" takes a date like 2027-01-31`);
      }
      return value;
    case 'text':
      return many.join(', ');
    case 'readOnly':
      throw new ToolProblem(`The field "${name}" can only be read`);
  }
}

function optionId(options: Property['options'], reference: string, fieldName: string): string {
  return (options.find(({ id }) => id === reference) ?? named(options, reference, `option of ${fieldName}`)).id;
}

async function descriptionOf(bench: Workbench, taskId: string, { description, appendToDescription }: Changes): Promise<RichNode> {
  if (description !== undefined && appendToDescription !== undefined) {
    throw new ToolProblem('Choose only one of description and appendToDescription');
  }
  const lines = await bench.openTask(taskId);
  const current = lines.find((line) => line.kind === 'description')?.data;
  if (!current) {
    throw new ToolProblem('The present description could not be read, so it was not changed. Try it again');
  }
  if (!current.editable) {
    throw new ToolProblem('This description has content that Vinyasa cannot write back. Change it in the tracker, or add a comment');
  }
  if (description === undefined) {
    return richDocument([...(current.body.content ?? []), ...(fromMarkdown(appendToDescription ?? '').content ?? [])]);
  }
  if (!survivesMarkdown(current.body)) {
    throw new ToolProblem('This description has a table with merged cells, which would be lost. Use appendToDescription');
  }
  return fromMarkdown(description);
}
