import { World } from '@vinyasa/fake-asana';
import type { FieldObject, ProjectObject, UserObject } from '@vinyasa/fake-asana';

export interface SmallWorld {
  world: World;
  ada: UserObject;
  grace: UserObject;
  roadmap: ProjectObject;
  secret: ProjectObject;
  priority: FieldObject;
  points: FieldObject;
}

export function smallWorld(): SmallWorld {
  const world = new World();
  const user = (gid: string, name: string): UserObject => {
    const created = { gid, name, email: `${name.toLowerCase()}@example.com`, token: `token-${name.toLowerCase()}`, isGuest: false };
    world.users.set(gid, created);
    return created;
  };
  const ada = user('101', 'Ada');
  const grace = user('102', 'Grace');
  world.teams.set('201', { gid: '201', name: 'Product' });
  world.tags.set('301', { gid: '301', name: 'Bug', color: 'light-red' });
  const priority: FieldObject = {
    gid: '401',
    name: 'Priority',
    type: 'enum',
    options: ['Urgent', 'High', 'Medium', 'Low'].map((name, index) => ({ gid: `41${index}`, name, color: 'red' })),
  };
  const points: FieldObject = { gid: '402', name: 'Story points', type: 'number', options: [] };
  world.fields.set(priority.gid, priority);
  world.fields.set(points.gid, points);
  const project = (gid: string, name: string, memberIds: string[], isPrivate: boolean): ProjectObject => {
    const created: ProjectObject = {
      gid,
      name,
      color: 'light-blue',
      teamId: '201',
      ownerId: ada.gid,
      memberIds,
      isPrivate,
      startOn: null,
      dueOn: null,
      statusType: 'on_track',
      fieldIds: [priority.gid, points.gid],
      sections: ['Todo', 'In Progress', 'Done'].map((section, index) => ({ gid: `${gid}${index + 1}`, name: section, taskIds: [] })),
      keyPrefix: null,
    };
    world.projects.set(gid, created);
    return created;
  };
  return {
    world,
    ada,
    grace,
    priority,
    points,
    roadmap: project('501', 'Roadmap', [ada.gid, grace.gid], false),
    secret: project('502', 'Secret', [ada.gid], true),
  };
}
