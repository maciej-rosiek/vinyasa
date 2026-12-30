import type { FieldObject, ProjectObject, StoryObject, TaskObject, UserObject } from './objects.ts';
import type { World } from './world.ts';

export type Resource = { [key: string]: unknown };

const STATUS_COLORS: Record<string, string> = {
  on_track: 'green',
  at_risk: 'yellow',
  off_track: 'red',
  on_hold: 'blue',
  complete: 'complete',
};

export function pickFields(resource: Resource, optionalFields: string | undefined): Resource {
  if (optionalFields === undefined) {
    return withCompactReferences(resource);
  }
  const picked: Resource = {};
  for (const path of optionalFields.split(',')) {
    copyPath(resource, picked, path.trim().split('.'));
  }
  return { gid: resource.gid, ...picked };
}

function withCompactReferences(resource: Resource): Resource {
  const compact = (value: unknown, key: string): unknown => {
    if (Array.isArray(value)) {
      return value.map((item) => compact(item, key));
    }
    if (!isResource(value) || !('gid' in value) || key === 'custom_fields') {
      return value;
    }
    const reference = { gid: value.gid, resource_type: value.resource_type };
    return key === 'created_by' ? reference : { ...reference, name: value.name };
  };
  return Object.fromEntries(Object.entries(resource).map(([key, value]) => [key, compact(value, key)]));
}

function copyPath(source: Resource, target: Resource, [head, ...rest]: string[]): void {
  if (head === undefined || !(head in source)) {
    return;
  }
  const value = source[head];
  if (Array.isArray(value)) {
    const existing = target[head];
    target[head] = value.map((item, index) =>
      isResource(item) ? pickNested(item, Array.isArray(existing) ? existing[index] : undefined, rest) : item,
    );
  } else {
    target[head] = isResource(value) ? pickNested(value, target[head], rest) : value;
  }
}

function pickNested(value: Resource, existing: unknown, rest: string[]): Resource {
  const base = 'gid' in value ? { gid: value.gid } : {};
  const nested: Resource = { ...base, ...(isResource(existing) ? existing : {}) };
  if (rest.length === 0) {
    return 'gid' in value ? nested : value;
  }
  copyPath(value, nested, rest);
  return nested;
}

function isResource(value: unknown): value is Resource {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function userResource(world: World, user: UserObject): Resource {
  return {
    gid: user.gid,
    resource_type: 'user',
    name: user.name,
    email: user.email,
    photo: null,
    workspaces: [{ ...world.workspace, resource_type: 'workspace' }],
  };
}

function namedUser(world: World, userId: string | null): Resource | null {
  const user = userId === null ? undefined : world.users.get(userId);
  return user ? { gid: user.gid, resource_type: 'user', name: user.name } : null;
}

export function projectResource(world: World, project: ProjectObject): Resource {
  const team = project.teamId === null ? undefined : world.teams.get(project.teamId);
  return {
    gid: project.gid,
    resource_type: 'project',
    name: project.name,
    color: project.color,
    archived: false,
    team: team ? { ...team, resource_type: 'team' } : null,
    owner: namedUser(world, project.ownerId),
    members: project.memberIds.map((userId) => namedUser(world, userId)),
    start_on: project.startOn,
    due_on: project.dueOn,
    permalink_url: `https://app.asana.com/0/${project.gid}/list`,
    current_status:
      project.statusType === null
        ? null
        : { gid: `${project.gid}1`, resource_type: 'project_status', color: STATUS_COLORS[project.statusType] },
    custom_field_settings: project.fieldIds.flatMap((fieldId) => {
      const field = world.fields.get(fieldId);
      return field ? [{ gid: `${project.gid}${fieldId}`, resource_type: 'custom_field_setting', custom_field: fieldResource(field) }] : [];
    }),
  };
}

function fieldResource(field: FieldObject): Resource {
  const subtype = field.type === 'custom_id' ? 'text' : field.type;
  return {
    gid: field.gid,
    resource_type: 'custom_field',
    name: field.name,
    resource_subtype: subtype,
    representation_type: field.type,
    is_value_read_only: field.type === 'custom_id',
    enum_options: field.options.map((option) => ({ ...option, resource_type: 'enum_option', enabled: true })),
  };
}

export function taskResource(world: World, viewerId: string, task: TaskObject): Resource {
  const visible = (projectIds: string[]) =>
    projectIds.map((projectId) => world.project(projectId)).filter((project) => world.canSeeProject(viewerId, project));
  const visibleProjects = visible(task.projectIds);
  const fieldIds = new Set(visible(fieldProjectIds(world, task)).flatMap((project) => project.fieldIds));
  const parent = task.parentId === null ? undefined : world.tasks.get(task.parentId);
  return {
    gid: task.gid,
    resource_type: 'task',
    resource_subtype: 'default_task',
    name: task.name,
    completed: task.completed,
    completed_at: task.completedAt,
    created_at: task.createdAt,
    modified_at: task.modifiedAt,
    created_by: namedUser(world, task.createdById),
    assignee: namedUser(world, task.assigneeId),
    followers: task.followerIds.map((userId) => namedUser(world, userId)),
    start_on: task.startOn,
    due_on: task.dueOn,
    parent: parent ? { gid: parent.gid, resource_type: 'task', name: parent.name } : null,
    num_subtasks: task.childIds.length,
    permalink_url: `https://app.asana.com/0/0/${task.gid}`,
    html_notes: task.htmlNotes,
    tags: task.tagIds.flatMap((tagId) => {
      const tag = world.tags.get(tagId);
      return tag ? [{ ...tag, resource_type: 'tag' }] : [];
    }),
    memberships: visibleProjects.map((project) => {
      const section = project.sections.find(({ taskIds }) => taskIds.includes(task.gid));
      return {
        project: { gid: project.gid, resource_type: 'project', name: project.name },
        section: section ? { gid: section.gid, resource_type: 'section', name: section.name } : null,
      };
    }),
    custom_fields: [...fieldIds].flatMap((fieldId) => {
      const field = world.fields.get(fieldId);
      return field ? [fieldValueResource(world, field, task)] : [];
    }),
  };
}

function fieldProjectIds(world: World, task: TaskObject): string[] {
  const parent = task.parentId === null ? undefined : world.tasks.get(task.parentId);
  return task.projectIds.length > 0 || !parent ? task.projectIds : fieldProjectIds(world, parent);
}

function fieldValueResource(world: World, field: FieldObject, task: TaskObject): Resource {
  const value = task.fieldValues[field.gid] ?? null;
  const optionNamed = (gid: string) => {
    const option = field.options.find((candidate) => candidate.gid === gid);
    return option ? [{ ...option, resource_type: 'enum_option' }] : [];
  };
  const ids = Array.isArray(value) ? value : [];
  const option = field.type === 'enum' && typeof value === 'string' ? (optionNamed(value)[0] ?? null) : null;
  const options = field.type === 'multi_enum' ? ids.flatMap(optionNamed) : [];
  return {
    ...fieldResource(field),
    enum_options: undefined,
    enum_value: option,
    multi_enum_values: options,
    number_value: typeof value === 'number' ? value : null,
    text_value: field.type === 'text' && typeof value === 'string' ? value : null,
    date_value: value !== null && typeof value === 'object' && 'date' in value ? { date: value.date, date_time: null } : null,
    people_value: field.type === 'people' ? ids.map((userId) => namedUser(world, userId)) : [],
    display_value: option?.name ?? (options.length > 0 ? options.map(({ name }) => name).join(', ') : displayOf(value)),
  };
}

function displayOf(value: unknown): string | null {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : null;
}

export function storyResource(world: World, story: StoryObject): Resource {
  return {
    gid: story.gid,
    resource_type: 'story',
    type: story.type,
    resource_subtype: story.subtype,
    text: story.text,
    html_text: story.htmlText,
    created_at: story.createdAt,
    created_by: namedUser(world, story.createdById),
  };
}
