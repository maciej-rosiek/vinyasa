import { isClosed, isEmptyDocument, mentionedUserIds } from '@vinyasa/core';
import type { CommandOf, Priority, PropertyValue, Task, TaskCommand } from '@vinyasa/core';
import { ProviderError } from '../port.ts';
import { EMPTY_FIELD_STATUS, DONE_STATUS } from './layout.ts';
import type { ProjectLayout } from './layout.ts';
import type { AsanaRest, Payload } from './rest.ts';
import { referenceSchema } from './schemas.ts';
import { writeAsanaCommentHtml, writeAsanaHtml } from './write-rich-text.ts';

export interface ExecutionContext {
  rest: AsanaRest;
  layoutFor(projectId: string): Promise<ProjectLayout>;
  workspaceId: string;
  task: Task | null;
}

export async function executeCommand(context: ExecutionContext, command: TaskCommand): Promise<{ createdId: string | null }> {
  if (command.type === 'createTask') {
    return { createdId: await createTask(context, command) };
  }
  if (command.type === 'addComment') {
    return { createdId: await addComment(context, command) };
  }
  await changeTask(context, command);
  return { createdId: null };
}

type ChangeCommand = Exclude<TaskCommand, CommandOf<'createTask'> | CommandOf<'addComment'>>;

async function changeTask(context: ExecutionContext, command: ChangeCommand): Promise<void> {
  const { rest } = context;
  const path = `/tasks/${command.taskId}`;
  switch (command.type) {
    case 'updateTask':
      return updateTask(context, command);
    case 'describeTask':
      return rest.put(path, { html_notes: writeAsanaHtml(command.body) });
    case 'placeTask':
      return placeTask(context, command);
    case 'placeSubIssue':
      return postIgnoringAnswer(rest, `${path}/setParent`, { parent: command.parentId, ...neighborOf(command) });
    case 'addToProject':
      return addToProject(context, command);
    case 'removeFromProject':
      return postIgnoringAnswer(rest, `${path}/removeProject`, { project: command.projectId });
    case 'setLabel':
      return postIgnoringAnswer(rest, `${path}/${command.on ? 'addTag' : 'removeTag'}`, { tag: command.labelId });
    case 'setSubscriber':
      return postIgnoringAnswer(rest, `${path}/${command.on ? 'addFollowers' : 'removeFollowers'}`, { followers: [command.userId] });
    case 'setBlockedBy':
      return postIgnoringAnswer(rest, `${path}/${command.on ? 'addDependencies' : 'removeDependencies'}`, {
        dependencies: [command.blockerId],
      });
    case 'deleteTask':
      return rest.delete(path);
    case 'editComment':
      return rest.put(`/stories/${command.commentId}`, { html_text: writeAsanaCommentHtml(command.body) });
    case 'deleteComment':
      return rest.delete(`/stories/${command.commentId}`);
  }
}

async function postIgnoringAnswer(rest: AsanaRest, path: string, data: Payload): Promise<void> {
  await rest.post(path, data);
}

async function createTask(context: ExecutionContext, command: CommandOf<'createTask'>): Promise<string> {
  const layout = command.projectId === null ? null : await context.layoutFor(command.projectId);
  const status = layout?.project.statuses.find(({ id }) => id === command.statusId);
  const customFields: Payload = {
    ...(layout?.statusFieldId && status && !isSynthetic(status.id) ? { [layout.statusFieldId]: status.id } : {}),
    ...(layout && command.priority !== 0 ? priorityChange([layout], command.priority) : {}),
    ...(layout?.estimateFieldId && command.estimate !== null ? { [layout.estimateFieldId]: command.estimate } : {}),
  };
  const created = await context.rest.post('/tasks', {
    name: command.title,
    ...(command.description === null || isEmptyDocument(command.description) ? {} : { html_notes: writeAsanaHtml(command.description) }),
    ...(command.assigneeId === null ? {} : { assignee: command.assigneeId }),
    ...(command.dueOn === null ? {} : { due_on: command.dueOn }),
    ...(command.labelIds.length === 0 ? {} : { tags: command.labelIds }),
    ...(command.parentId === null ? { workspace: context.workspaceId } : { parent: command.parentId }),
    ...(command.projectId === null ? {} : { projects: [command.projectId] }),
    ...(Object.keys(customFields).length === 0 ? {} : { custom_fields: customFields }),
    ...(status && isClosed(status.kind) ? { completed: true } : {}),
  });
  const { gid } = referenceSchema.parse(created);
  if (layout && !layout.statusFieldId && status && !isSynthetic(status.id)) {
    await context.rest.post(`/sections/${status.id}/addTask`, { task: gid });
  }
  return gid;
}

async function updateTask({ rest, layoutFor, task }: ExecutionContext, { taskId, changes }: CommandOf<'updateTask'>): Promise<void> {
  const needsLayout = changes.priority !== undefined || changes.estimate !== undefined;
  const layouts = needsLayout ? await Promise.all((task?.placements ?? []).map(({ projectId }) => layoutFor(projectId))) : [];
  const customFields: Payload = {
    ...(changes.priority === undefined ? {} : priorityChange(layouts, changes.priority)),
    ...(changes.estimate === undefined ? {} : estimateChange(layouts, changes.estimate)),
    ...(await propertyChanges(changes.properties ?? {}, task, layoutFor)),
  };
  await rest.put(`/tasks/${taskId}`, {
    ...(changes.title === undefined ? {} : { name: changes.title }),
    ...(changes.assigneeId === undefined ? {} : { assignee: changes.assigneeId }),
    ...(changes.startOn === undefined ? {} : { start_on: changes.startOn, due_on: changes.dueOn ?? task?.dueOn ?? null }),
    ...(changes.dueOn === undefined ? {} : { due_on: changes.dueOn }),
    ...(Object.keys(customFields).length === 0 ? {} : { custom_fields: customFields }),
  });
}

function priorityChange(layouts: ProjectLayout[], priority: Priority): Payload {
  const field = layouts.map(({ priorityField }) => priorityField).find((candidate) => candidate !== null);
  if (!field) {
    throw new ProviderError('rejected', 'This project has no priority field in Asana');
  }
  const option = field.levels.find((level) => level.priority === priority);
  if (!option && priority !== 0) {
    throw new ProviderError('rejected', 'The priority field in Asana has no such option');
  }
  return { [field.id]: option?.optionId ?? null };
}

function estimateChange(layouts: ProjectLayout[], estimate: number | null): Payload {
  const fieldId = layouts.map(({ estimateFieldId }) => estimateFieldId).find((candidate) => candidate !== null);
  if (!fieldId) {
    throw new ProviderError('rejected', 'This project has no estimate field in Asana');
  }
  return { [fieldId]: estimate };
}

async function propertyChanges(
  properties: Record<string, PropertyValue>,
  task: Task | null,
  layoutFor: ExecutionContext['layoutFor'],
): Promise<Payload> {
  if (Object.keys(properties).length === 0) {
    return {};
  }
  const layouts = await Promise.all((task?.placements ?? []).map(({ projectId }) => layoutFor(projectId)));
  const definitions = layouts.flatMap(({ project }) => project.properties);
  return Object.fromEntries(
    Object.entries(properties).map(([id, value]) => {
      const isDate = definitions.some((property) => property.id === id && property.type === 'date');
      return [id, isDate && typeof value === 'string' ? { date: value } : value];
    }),
  );
}

async function placeTask(context: ExecutionContext, command: CommandOf<'placeTask'>): Promise<void> {
  const { rest, task } = context;
  const path = `/tasks/${command.taskId}`;
  const wasCompleted = task?.completedAt !== null && task !== null;
  if (command.projectId === null) {
    return rest.put(path, { completed: command.statusId === DONE_STATUS.id });
  }
  const layout = await context.layoutFor(command.projectId);
  const status = layout.project.statuses.find(({ id }) => id === command.statusId);
  if (!status) {
    throw new ProviderError('rejected', 'This status is no longer in the project');
  }
  const completed = isClosed(status.kind);
  const completion = completed === wasCompleted ? {} : { completed };
  if (status.id === DONE_STATUS.id) {
    return rest.put(path, { completed: true });
  }
  const isReordering = command.beforeId !== null || command.afterId !== null;
  if (layout.statusFieldId) {
    await rest.put(path, {
      ...completion,
      custom_fields: { [layout.statusFieldId]: status.id === EMPTY_FIELD_STATUS.id ? null : status.id },
    });
    if (isReordering) {
      await insertNextToNeighbor(command, (neighbor) => rest.post(`${path}/addProject`, { project: command.projectId, ...neighbor }));
    }
    return;
  }
  await insertNextToNeighbor(command, (neighbor) => rest.post(`/sections/${status.id}/addTask`, { task: command.taskId, ...neighbor }));
  if (completion.completed !== undefined) {
    await rest.put(path, completion);
  }
}

async function insertNextToNeighbor(
  { beforeId, afterId }: CommandOf<'placeTask'>,
  insert: (neighbor: Payload) => Promise<unknown>,
): Promise<void> {
  if (beforeId === null && afterId === null) {
    await insert({});
    return;
  }
  try {
    await insert(neighborOf({ beforeId, afterId }));
  } catch (error) {
    if (!(error instanceof ProviderError) || error.failure !== 'rejected') {
      throw error;
    }
    await insert({});
  }
}

function neighborOf({ beforeId, afterId }: Pick<CommandOf<'placeTask'>, 'beforeId' | 'afterId'>): Payload {
  return beforeId === null ? { insert_after: afterId } : { insert_before: beforeId };
}

async function addToProject(context: ExecutionContext, { taskId, projectId, statusId }: CommandOf<'addToProject'>): Promise<void> {
  const layout = await context.layoutFor(projectId);
  const section = layout.statusFieldId === null && statusId !== null && !isSynthetic(statusId) ? { section: statusId } : {};
  await context.rest.post(`/tasks/${taskId}/addProject`, { project: projectId, ...section });
}

async function addComment({ rest, task }: ExecutionContext, { taskId, body }: CommandOf<'addComment'>): Promise<string> {
  const newFollowers = mentionedUserIds(body).filter((userId) => !task?.subscriberIds.includes(userId));
  if (newFollowers.length > 0) {
    await rest.post(`/tasks/${taskId}/addFollowers`, { followers: newFollowers });
  }
  const story = await rest.post(`/tasks/${taskId}/stories`, { html_text: writeAsanaCommentHtml(body) });
  return referenceSchema.parse(story).gid;
}

function isSynthetic(statusId: string): boolean {
  return statusId === DONE_STATUS.id || statusId === EMPTY_FIELD_STATUS.id;
}
