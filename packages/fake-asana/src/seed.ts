import type { FieldObject, FieldValue, ProjectObject, TagObject, UserObject } from './objects.ts';
import { PROJECTS, SUBTASKS, COMMENTS, DESCRIPTIONS } from './seed-content.ts';
import type { ProjectContent } from './seed-content.ts';
import { World } from './world.ts';

export const DEMO_TOKEN = 'demo-token';

const DAY_MS = 86_400_000;
const PEOPLE = [
  'Alex Rivera',
  'Priya Natarajan',
  'Jonas Lindqvist',
  'Mei Tanaka',
  'Sofia Moretti',
  'Daniel Okafor',
  'Hannah Weiss',
  'Lucas Ferreira',
  'Amara Diallo',
  'Tom Becker',
  'Yuki Sato',
  'Elena Petrova',
];
const TEAMS = ['Product', 'Platform', 'Design', 'Growth'];
const TAGS: [string, string][] = [
  ['Bug', 'light-red'],
  ['Feature', 'light-purple'],
  ['Improvement', 'light-blue'],
  ['Customer request', 'light-orange'],
  ['Tech debt', 'light-yellow'],
  ['Accessibility', 'light-green'],
  ['Security', 'dark-red'],
  ['Performance', 'dark-teal'],
];
const WORKFLOW = ['Backlog', 'Todo', 'In Progress', 'In Review', 'Done'];

export interface SeedOptions {
  taskCount: number;
}

export function seedWorld({ taskCount }: SeedOptions): World {
  const world = new World();
  const random = randomNumbers(42);
  const pick = <T>(items: readonly T[]): T => {
    const item = items[Math.floor(random() * items.length)];
    if (item === undefined) {
      throw new Error('nothing to pick from');
    }
    return item;
  };

  const users = PEOPLE.map((name, index): UserObject => ({
    gid: String(9_100_000_001 + index),
    name,
    email: `${name.toLowerCase().replace(' ', '.')}@example.com`,
    token: index === 0 ? DEMO_TOKEN : `${DEMO_TOKEN}-${index + 1}`,
    isGuest: false,
  }));
  users.forEach((user) => world.users.set(user.gid, user));
  const teams = TEAMS.map((name) => ({ gid: world.newId(), name }));
  teams.forEach((team) => world.teams.set(team.gid, team));
  const tags = TAGS.map(([name, color]): TagObject => ({ gid: world.newId(), name, color }));
  tags.forEach((tag) => world.tags.set(tag.gid, tag));

  const fields = seedFields(world);
  const projects = PROJECTS.map((content) => ({ content, project: seedProject(world, content, teams, users, fields) }));

  const ids = users.map(({ gid }) => gid);
  for (let index = 0; index < taskCount; index += 1) {
    const { content, project } = projects[index % projects.length] ?? pick(projects);
    const round = Math.floor(index / projects.length);
    const title = content.titles[round % content.titles.length] ?? pick(content.titles);
    const area = pick(content.areas);
    const createdAt = new Date(Date.now() - Math.floor((0.02 + random() * 0.98) * 120 * DAY_MS)).toISOString();
    const name = round < content.titles.length ? title : `${title} in ${area}`;
    const section = weightedSection(project, random());
    const isDone = section.name === 'Done';
    const task = world.createTask(
      pick(ids),
      {
        name,
        createdAt,
        htmlNotes: random() < 0.6 ? pick(DESCRIPTIONS).replaceAll('{area}', area) : '<body></body>',
        assigneeId: random() < 0.8 ? pick(random() < 0.25 ? ids.slice(0, 1) : ids) : null,
        dueOn: random() < 0.35 ? new Date(Date.now() + (random() * 40 - 8) * DAY_MS).toISOString().slice(0, 10) : null,
        tagIds: random() < 0.55 ? [...new Set([pick(tags).gid, ...(random() < 0.2 ? [pick(tags).gid] : [])])] : [],
        fieldValues: seedValues(project, fields, random, pick),
      },
      { projectId: project.gid, sectionId: section.gid },
    );
    if (isDone) {
      task.completed = true;
      task.completedAt = new Date(Date.parse(createdAt) + random() * (Date.now() - Date.parse(createdAt))).toISOString();
    }
    if (random() < 0.12) {
      SUBTASKS.slice(0, 2 + Math.floor(random() * 3)).forEach((subtask) => {
        world.createTask(
          task.createdById,
          { name: subtask, completed: random() < 0.4, assigneeId: task.assigneeId, createdAt },
          { parentId: task.gid },
        );
      });
    }
    if (random() < 0.3) {
      world.addComment(pick(ids), task.gid, `<body>${pick(COMMENTS)}</body>`, new Date(Date.parse(createdAt) + 3_600_000).toISOString());
    }
    task.modifiedAt = task.completedAt ?? createdAt;
  }
  world.notifications.splice(25);
  world.notifications.forEach((notification, index) => {
    notification.userId = ids[0] ?? notification.userId;
    notification.createdById = ids[1 + (index % (ids.length - 1))] ?? notification.createdById;
    notification.createdAt = new Date(Date.now() - (index + 1) * 2.7 * 3_600_000).toISOString();
    notification.read = index > 5;
  });
  world.events.length = 0;
  return world;
}

interface SeedFields {
  priority: FieldObject;
  points: FieldObject;
  key: FieldObject;
  status: FieldObject;
  platform: FieldObject;
}

function seedFields(world: World): SeedFields {
  const field = (name: string, type: FieldObject['type'], options: [string, string][] = []): FieldObject => {
    const created = {
      gid: world.newId(),
      name,
      type,
      options: options.map(([label, color]) => ({ gid: world.newId(), name: label, color })),
    };
    world.fields.set(created.gid, created);
    return created;
  };
  return {
    priority: field('Priority', 'enum', [
      ['Urgent', 'red'],
      ['High', 'orange'],
      ['Medium', 'yellow'],
      ['Low', 'blue'],
    ]),
    points: field('Story points', 'number'),
    key: field('ID', 'custom_id'),
    status: field('Status', 'enum', [
      ['Planned', 'none'],
      ['In progress', 'yellow'],
      ['Shipped', 'green'],
    ]),
    platform: field('Platform', 'multi_enum', [
      ['Web', 'blue'],
      ['iOS', 'purple'],
      ['Android', 'green'],
    ]),
  };
}

function seedProject(
  world: World,
  content: ProjectContent,
  teams: { gid: string; name: string }[],
  users: UserObject[],
  fields: SeedFields,
): ProjectObject {
  const sectionNames = content.usesStatusField ? ['Website', 'Campaigns', 'Events'] : WORKFLOW;
  const project: ProjectObject = {
    gid: world.newId(),
    name: content.name,
    color: content.color,
    teamId: teams.find(({ name }) => name === content.team)?.gid ?? null,
    ownerId: users[content.owner]?.gid ?? null,
    memberIds: users.slice(content.includesDemoUser ? 0 : 1, content.isPrivate ? 4 : users.length).map(({ gid }) => gid),
    isPrivate: content.isPrivate,
    startOn: null,
    dueOn: new Date(Date.now() + content.dueInDays * DAY_MS).toISOString().slice(0, 10),
    statusType: content.status,
    fieldIds: content.usesStatusField
      ? [fields.status.gid, fields.priority.gid]
      : [fields.key.gid, fields.priority.gid, fields.points.gid, fields.platform.gid],
    sections: sectionNames.map((name) => ({ gid: world.newId(), name, taskIds: [] })),
    keyPrefix: content.usesStatusField ? null : content.key,
  };
  world.projects.set(project.gid, project);
  return project;
}

function seedValues(
  project: ProjectObject,
  fields: SeedFields,
  random: () => number,
  pick: <T>(items: readonly T[]) => T,
): Record<string, FieldValue> {
  const usesStatusField = project.fieldIds.includes(fields.status.gid);
  return {
    ...(random() < 0.7 ? { [fields.priority.gid]: pick(fields.priority.options).gid } : {}),
    ...(usesStatusField ? { [fields.status.gid]: pick(fields.status.options).gid } : {}),
    ...(!usesStatusField && random() < 0.5 ? { [fields.points.gid]: pick([1, 2, 3, 5, 8]) } : {}),
    ...(!usesStatusField && random() < 0.3 ? { [fields.platform.gid]: [pick(fields.platform.options).gid] } : {}),
  };
}

function weightedSection({ sections }: ProjectObject, chance: number) {
  const weights =
    sections.length === WORKFLOW.length ? [0.34, 0.58, 0.68, 0.74, 1] : sections.map((_, index) => (index + 1) / sections.length);
  const section = sections[weights.findIndex((weight) => chance <= weight)] ?? sections[0];
  if (!section) {
    throw new Error('the project has no sections');
  }
  return section;
}

function randomNumbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) % 4_294_967_296;
    return state / 4_294_967_296;
  };
}
