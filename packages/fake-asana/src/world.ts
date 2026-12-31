import type {
  AttachmentObject,
  EventObject,
  FieldObject,
  FieldValue,
  NotificationObject,
  ProjectObject,
  SectionObject,
  StoryObject,
  TagObject,
  TaskObject,
  TeamObject,
  UserObject,
} from './objects.ts';

export interface TaskDraft {
  name: string;
  htmlNotes?: string;
  completed?: boolean;
  assigneeId?: string | null;
  startOn?: string | null;
  dueOn?: string | null;
  tagIds?: string[];
  fieldValues?: Record<string, FieldValue>;
  createdAt?: string;
}

export type TaskChanges = Partial<TaskDraft>;

export interface Neighbor {
  before?: string | undefined;
  after?: string | undefined;
}

interface LoggedEvent {
  resourceIds: ReadonlySet<string>;
  event: EventObject;
}

const COMPLETED_STORY = 'marked_complete';

export class FakeAsanaError extends Error {
  readonly status: 400 | 403 | 404;

  constructor(status: 400 | 403 | 404, message: string) {
    super(message);
    this.status = status;
  }
}

export class World {
  readonly formerMemberIds = new Set<string>();
  readonly workspace = { gid: '9000000001', name: 'Demo workspace' };
  readonly users = new Map<string, UserObject>();
  readonly teams = new Map<string, TeamObject>();
  readonly tags = new Map<string, TagObject>();
  readonly fields = new Map<string, FieldObject>();
  readonly projects = new Map<string, ProjectObject>();
  readonly tasks = new Map<string, TaskObject>();
  readonly stories = new Map<string, StoryObject>();
  readonly attachments = new Map<string, AttachmentObject>();
  readonly notifications: NotificationObject[] = [];
  readonly events: LoggedEvent[] = [];
  readonly storiesByTask = new Map<string, string[]>();
  onEvent: (logged: LoggedEvent) => void = () => {};
  #nextId = 1_200_000_000;
  #lastInstant = 0;
  readonly #nextKeys = new Map<string, number>();

  newId(): string {
    this.#nextId += 1;
    return String(this.#nextId);
  }

  now(): string {
    this.#lastInstant = Math.max(Date.now(), this.#lastInstant + 1);
    return new Date(this.#lastInstant).toISOString();
  }

  task(gid: string): TaskObject {
    return found(this.tasks.get(gid), 'task');
  }

  project(gid: string): ProjectObject {
    return found(this.projects.get(gid), 'project');
  }

  sectionOf(gid: string): { project: ProjectObject; section: SectionObject } {
    for (const project of this.projects.values()) {
      const section = project.sections.find((candidate) => candidate.gid === gid);
      if (section) {
        return { project, section };
      }
    }
    throw new FakeAsanaError(404, 'section: Unknown object');
  }

  canSeeProject(userId: string, project: ProjectObject): boolean {
    if (this.formerMemberIds.has(userId)) {
      return false;
    }
    if (project.memberIds.includes(userId)) {
      return true;
    }
    return !project.isPrivate && this.users.get(userId)?.isGuest !== true;
  }

  canSeeTask(userId: string, task: TaskObject): boolean {
    if (this.formerMemberIds.has(userId)) {
      return false;
    }
    const isInvolved = task.assigneeId === userId || task.createdById === userId || task.followerIds.includes(userId);
    const parent = task.parentId === null ? undefined : this.tasks.get(task.parentId);
    return (
      isInvolved ||
      task.projectIds.some((projectId) => this.canSeeProject(userId, this.project(projectId))) ||
      (parent !== undefined && this.canSeeTask(userId, parent))
    );
  }

  createTask(
    userId: string,
    draft: TaskDraft,
    place: { projectId?: string | undefined; sectionId?: string | undefined; parentId?: string | undefined },
  ): TaskObject {
    const createdAt = draft.createdAt ?? this.now();
    const task: TaskObject = {
      gid: this.newId(),
      name: draft.name,
      htmlNotes: draft.htmlNotes ?? '<body></body>',
      completed: draft.completed ?? false,
      completedAt: draft.completed === true ? createdAt : null,
      createdAt,
      modifiedAt: createdAt,
      createdById: userId,
      assigneeId: draft.assigneeId ?? null,
      followerIds: [...new Set([userId, ...(draft.assigneeId ? [draft.assigneeId] : [])])],
      startOn: draft.startOn ?? null,
      dueOn: draft.dueOn ?? null,
      parentId: place.parentId ?? null,
      childIds: [],
      tagIds: draft.tagIds ?? [],
      projectIds: [],
      blockedByIds: [],
      fieldValues: draft.fieldValues ?? {},
    };
    this.tasks.set(task.gid, task);
    if (place.parentId !== undefined) {
      const parent = this.task(place.parentId);
      parent.childIds.push(task.gid);
      this.#touch(parent);
      this.#log(userId, 'changed', 'task', parent.gid, null, parent);
    }
    if (place.projectId !== undefined) {
      this.addToProject(userId, task.gid, place.projectId, place.sectionId);
    }
    this.#log(
      userId,
      'added',
      'task',
      task.gid,
      place.parentId === undefined ? null : { gid: place.parentId, resource_type: 'task' },
      task,
    );
    if (task.assigneeId !== null && task.assigneeId !== userId) {
      this.#notify(task.assigneeId, task, 'assigned', userId);
    }
    return task;
  }

  updateTask(userId: string, taskId: string, changes: TaskChanges): TaskObject {
    const task = this.task(taskId);
    const previousAssignee = task.assigneeId;
    if (changes.startOn && !(changes.dueOn ?? task.dueOn)) {
      throw new FakeAsanaError(400, 'start_on: A due date must be present to set a start date');
    }
    task.name = changes.name ?? task.name;
    task.htmlNotes = changes.htmlNotes ?? task.htmlNotes;
    task.assigneeId = changes.assigneeId === undefined ? task.assigneeId : changes.assigneeId;
    task.startOn = changes.startOn === undefined ? task.startOn : changes.startOn;
    task.dueOn = changes.dueOn === undefined ? task.dueOn : changes.dueOn;
    task.fieldValues = { ...task.fieldValues, ...changes.fieldValues };
    this.#touch(task);
    if (changes.completed !== undefined && changes.completed !== task.completed) {
      task.completed = changes.completed;
      task.completedAt = changes.completed ? task.modifiedAt : null;
      this.#addStory(
        userId,
        task,
        'system',
        changes.completed ? COMPLETED_STORY : 'marked_incomplete',
        changes.completed ? 'marked this task complete' : 'marked this task incomplete',
      );
    }
    if (task.assigneeId !== previousAssignee) {
      const assignee = task.assigneeId === null ? null : this.users.get(task.assigneeId);
      this.#addStory(
        userId,
        task,
        'system',
        assignee ? 'assigned' : 'unassigned',
        assignee ? `assigned to ${assignee.name}` : 'unassigned this task',
      );
      if (task.assigneeId !== null) {
        task.followerIds = [...new Set([...task.followerIds, task.assigneeId])];
      }
    }
    this.#log(userId, 'changed', 'task', task.gid, null, task);
    return task;
  }

  deleteTask(userId: string, taskId: string): void {
    const task = this.task(taskId);
    this.#log(userId, 'deleted', 'task', task.gid, null, task);
    for (const projectId of task.projectIds) {
      removeFromSections(this.project(projectId), taskId);
    }
    if (task.parentId !== null) {
      const parent = this.task(task.parentId);
      parent.childIds = parent.childIds.filter((childId) => childId !== taskId);
      this.#touch(parent);
      this.#log(userId, 'changed', 'task', parent.gid, null, parent);
    }
    this.tasks.delete(taskId);
  }

  addToProject(userId: string, taskId: string, projectId: string, sectionId?: string, neighbor: Neighbor = {}): void {
    const task = this.task(taskId);
    const project = this.project(projectId);
    const current = project.sections.find(({ taskIds }) => taskIds.includes(taskId));
    const section = sectionId === undefined ? (current ?? project.sections[0]) : project.sections.find(({ gid }) => gid === sectionId);
    if (!section) {
      throw new FakeAsanaError(400, 'section: Not in the project');
    }
    const target = neighbor.before ?? neighbor.after;
    if (target !== undefined && !section.taskIds.includes(target)) {
      throw new FakeAsanaError(400, 'insert_before: The task is not in the section');
    }
    removeFromSections(project, taskId);
    const index = target === undefined ? 0 : section.taskIds.indexOf(target) + (neighbor.before === undefined ? 1 : 0);
    section.taskIds.splice(index, 0, taskId);
    const isNew = !task.projectIds.includes(projectId);
    if (isNew) {
      task.projectIds.push(projectId);
      this.#assignKey(project, task);
      this.#log(userId, 'added', 'task', taskId, { gid: projectId, resource_type: 'project' }, task);
    }
    this.#touch(task);
    if (current && current !== section) {
      this.#addStory(userId, task, 'system', 'section_changed', `moved this task from ${current.name} to ${section.name}`);
      this.#log(userId, 'added', 'task', taskId, { gid: section.gid, resource_type: 'section' }, task);
    }
  }

  removeFromProject(userId: string, taskId: string, projectId: string): void {
    const task = this.task(taskId);
    this.#log(userId, 'removed', 'task', taskId, { gid: projectId, resource_type: 'project' }, task);
    removeFromSections(this.project(projectId), taskId);
    task.projectIds = task.projectIds.filter((candidate) => candidate !== projectId);
    this.#touch(task);
  }

  setParent(userId: string, taskId: string, parentId: string | null, neighbor: Neighbor): void {
    const task = this.task(taskId);
    const parent = parentId === null ? null : this.task(parentId);
    const target = neighbor.before ?? neighbor.after;
    if (target !== undefined && !parent?.childIds.includes(target)) {
      throw new FakeAsanaError(400, 'insert_before: The task is not a subtask of the parent');
    }
    if (task.parentId !== parentId) {
      const previous = task.parentId === null ? null : this.task(task.parentId);
      if (previous) {
        previous.childIds = previous.childIds.filter((childId) => childId !== taskId);
      }
      task.parentId = parentId;
      this.#log(userId, 'added', 'task', taskId, parentId === null ? null : { gid: parentId, resource_type: 'task' }, task);
    }
    if (!parent) {
      return;
    }
    const others = parent.childIds.filter((childId) => childId !== taskId);
    const index = target === undefined ? others.length : others.indexOf(target) + (neighbor.before === undefined ? 1 : 0);
    parent.childIds = others.toSpliced(index, 0, taskId);
  }

  changeTask(userId: string, taskId: string, change: (task: TaskObject) => void): void {
    const task = this.task(taskId);
    change(task);
    this.#touch(task);
    this.#log(userId, 'changed', 'task', taskId, null, task);
  }

  addComment(userId: string, taskId: string, htmlText: string, createdAt?: string): StoryObject {
    const task = this.task(taskId);
    const story = this.#addStory(
      userId,
      task,
      'comment',
      'comment_added',
      plainTextOf(htmlText),
      this.#withMentionNames(htmlText),
      createdAt,
    );
    task.followerIds
      .filter((followerId) => followerId !== userId)
      .forEach((followerId) => this.#notify(followerId, task, 'comment_added', userId));
    task.followerIds = [...new Set([...task.followerIds, userId])];
    return story;
  }

  changeComment(userId: string, storyId: string, htmlText: string): StoryObject {
    const story = found(this.stories.get(storyId), 'story');
    if (story.createdById !== userId) {
      throw new FakeAsanaError(403, 'You can only edit your own comments');
    }
    story.htmlText = this.#withMentionNames(htmlText);
    story.text = plainTextOf(htmlText);
    this.#log(userId, 'changed', 'story', storyId, { gid: story.taskId, resource_type: 'task' }, this.task(story.taskId));
    return story;
  }

  deleteComment(userId: string, storyId: string): void {
    const story = found(this.stories.get(storyId), 'story');
    if (story.createdById !== userId) {
      throw new FakeAsanaError(403, 'You can only delete your own comments');
    }
    this.#log(userId, 'deleted', 'story', storyId, { gid: story.taskId, resource_type: 'task' }, this.task(story.taskId));
    this.stories.delete(storyId);
    this.storiesByTask.set(
      story.taskId,
      (this.storiesByTask.get(story.taskId) ?? []).filter((gid) => gid !== storyId),
    );
  }

  addAttachment(userId: string, taskId: string, file: { name: string; type: string; content: Uint8Array<ArrayBuffer> }): AttachmentObject {
    const attachment: AttachmentObject = { gid: this.newId(), taskId, ...file, createdAt: this.now() };
    this.attachments.set(attachment.gid, attachment);
    this.#log(userId, 'added', 'attachment', attachment.gid, { gid: taskId, resource_type: 'task' }, this.task(taskId));
    return attachment;
  }

  renameSection(userId: string, sectionId: string, name: string): void {
    const { project, section } = this.sectionOf(sectionId);
    section.name = name;
    this.#record({ resourceIds: new Set([project.gid]), event: this.#event(userId, 'changed', 'section', sectionId, null) });
  }

  #assignKey(project: ProjectObject, task: TaskObject): void {
    const keyField = [...this.fields.values()].find(({ type }) => type === 'custom_id');
    if (project.keyPrefix !== null && keyField && task.fieldValues[keyField.gid] === undefined) {
      const next = (this.#nextKeys.get(project.keyPrefix) ?? 0) + 1;
      this.#nextKeys.set(project.keyPrefix, next);
      task.fieldValues[keyField.gid] = `${project.keyPrefix}-${next}`;
    }
  }

  #addStory(
    userId: string,
    task: TaskObject,
    type: StoryObject['type'],
    subtype: string,
    text: string,
    htmlText = `<body>${escape(text)}</body>`,
    createdAt = this.now(),
  ): StoryObject {
    const story: StoryObject = { gid: this.newId(), taskId: task.gid, type, subtype, text, htmlText, createdAt, createdById: userId };
    this.stories.set(story.gid, story);
    this.storiesByTask.set(task.gid, [...(this.storiesByTask.get(task.gid) ?? []), story.gid]);
    this.#log(userId, 'added', 'story', story.gid, { gid: task.gid, resource_type: 'task' }, task);
    return story;
  }

  #withMentionNames(html: string): string {
    return html.replace(/<a data-asana-gid="(\d+)"\/>/g, (whole, gid: string) => {
      const name = this.users.get(gid)?.name;
      return name === undefined
        ? whole
        : `<a href="https://app.asana.com/0/${gid}/list" data-asana-accessible="true" data-asana-dynamic="true" data-asana-type="user" data-asana-gid="${gid}">@${escape(name)}</a>`;
    });
  }

  #notify(userId: string, task: TaskObject, subtype: string, actorId: string): void {
    this.notifications.unshift({
      gid: this.newId(),
      userId,
      taskId: task.gid,
      subtype,
      createdAt: this.now(),
      createdById: actorId,
      read: false,
    });
  }

  #touch(task: TaskObject): void {
    task.modifiedAt = this.now();
  }

  #log(userId: string, action: EventObject['action'], type: string, gid: string, parent: EventObject['parent'], task: TaskObject): void {
    const ids = new Set<string>([task.gid]);
    for (
      let current: TaskObject | undefined = task;
      current;
      current = current.parentId === null ? undefined : this.tasks.get(current.parentId)
    ) {
      ids.add(current.gid);
      current.projectIds.forEach((projectId) => ids.add(projectId));
    }
    this.#record({ resourceIds: ids, event: this.#event(userId, action, type, gid, parent) });
  }

  #record(logged: LoggedEvent): void {
    this.events.push(logged);
    this.onEvent(logged);
  }

  #event(userId: string, action: EventObject['action'], type: string, gid: string, parent: EventObject['parent']): EventObject {
    return {
      user: { gid: userId, resource_type: 'user' },
      created_at: this.now(),
      type,
      action,
      resource: { gid, resource_type: type },
      parent,
    };
  }
}

function removeFromSections(project: ProjectObject, taskId: string): void {
  for (const section of project.sections) {
    const index = section.taskIds.indexOf(taskId);
    if (index >= 0) {
      section.taskIds.splice(index, 1);
    }
  }
}

function found<T>(value: T | undefined, kind: string): T {
  if (value === undefined) {
    throw new FakeAsanaError(404, `${kind}: Unknown object`);
  }
  return value;
}

function plainTextOf(html: string): string {
  return html.replace(/<[^>]*>/g, '');
}

function escape(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}
