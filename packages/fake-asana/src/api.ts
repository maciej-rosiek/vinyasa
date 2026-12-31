import { Hono } from 'hono';
import type { Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import { z } from 'zod';
import type { FieldValue, TaskObject, UserObject } from './objects.ts';
import { pickFields, projectResource, storyResource, taskResource, userResource } from './resources.ts';
import type { Resource } from './resources.ts';
import { FakeAsanaError } from './world.ts';
import type { TaskChanges, World } from './world.ts';

const DEFAULT_PAGE_SIZE = 100;
const EVENTS_PER_PAGE = 100;

type Variables = { Variables: { user: UserObject } };

const fieldValue: z.ZodType<FieldValue> = z.union([z.string(), z.number(), z.array(z.string()), z.object({ date: z.string() }), z.null()]);

const taskBody = z.object({
  name: z.string().optional(),
  html_notes: z.string().optional(),
  completed: z.boolean().optional(),
  assignee: z.string().nullable().optional(),
  start_on: z.string().nullable().optional(),
  due_on: z.string().nullable().optional(),
  tags: z.array(z.string()).optional(),
  projects: z.array(z.string()).optional(),
  workspace: z.string().optional(),
  parent: z.string().optional(),
  custom_fields: z.record(z.string(), fieldValue).optional(),
});

const neighborBody = z.object({ insert_before: z.string().optional(), insert_after: z.string().optional() });

export interface Exchange {
  method: string;
  path: string;
  query: Record<string, string | undefined>;
  body: unknown;
  status: number;
  answer: unknown;
}

export interface AsanaApiOptions {
  world: World;
  publicUrl: () => string;
  subscribe: (resource: string, target: string) => Promise<Resource>;
  userOfToken: (token: string) => UserObject | undefined;
  onExchange: (exchange: Exchange) => void;
  latencyMs: number;
}

export function asanaApi({ world, publicUrl, subscribe, userOfToken, onExchange, latencyMs }: AsanaApiOptions): Hono<Variables> {
  const authenticated = createMiddleware<Variables>(async (context, next) => {
    const user = userOfToken((context.req.header('authorization') ?? '').replace(/^Bearer /, ''));
    if (!user) {
      return context.json({ errors: [{ message: 'Not Authorized' }] }, 401);
    }
    context.set('user', user);
    await new Promise((resolve) => setTimeout(resolve, latencyMs));
    return next();
  });

  const recorded = createMiddleware<Variables>(async (context, next) => {
    const isJson = context.req.header('content-type')?.startsWith('application/json') === true;
    const body: unknown = isJson ? await context.req.json() : null;
    await next();
    const answer: unknown = await context.res.clone().json();
    onExchange({
      method: context.req.method,
      path: context.req.path,
      query: context.req.query(),
      body,
      status: context.res.status,
      answer,
    });
  });

  const bodyOf = async <T extends z.ZodType>(context: Context, schema: T): Promise<z.output<T>> =>
    schema.parse(z.object({ data: z.unknown() }).parse(await context.req.json()).data);

  const one = (context: Context, resource: Resource, status: 200 | 201 = 200) =>
    context.json({ data: pickFields(resource, context.req.query('opt_fields')) }, status);

  const many = (context: Context, resources: Resource[]) => {
    const limit = Number(context.req.query('limit') ?? DEFAULT_PAGE_SIZE);
    const start = Number(context.req.query('offset') ?? 0);
    const end = start + limit;
    const data = resources.slice(start, end).map((resource) => pickFields(resource, context.req.query('opt_fields')));
    const next = end < resources.length ? { offset: String(end), path: context.req.path, uri: `${publicUrl()}${context.req.path}` } : null;
    return context.json({ data, next_page: next });
  };

  const visibleTask = (context: Context<Variables>, gid: string | undefined): TaskObject => {
    const task = world.task(gid ?? '');
    if (!world.canSeeTask(context.get('user').gid, task)) {
      throw new FakeAsanaError(403, 'task: Forbidden');
    }
    return task;
  };

  const visibleProject = (context: Context<Variables>, gid: string | undefined) => {
    const project = world.project(gid ?? '');
    if (!world.canSeeProject(context.get('user').gid, project)) {
      throw new FakeAsanaError(403, 'project: Forbidden');
    }
    return project;
  };

  const taskOf = (context: Context<Variables>, task: TaskObject) => taskResource(world, context.get('user').gid, task);

  const recentTasks = (context: Context<Variables>, tasks: TaskObject[]) => {
    const since = context.req.query('completed_since');
    return tasks
      .filter(({ completedAt }) => since === undefined || completedAt === null || completedAt >= since)
      .map((task) => taskOf(context, task));
  };

  const changesOf = (body: z.output<typeof taskBody>): TaskChanges => ({
    ...(body.name === undefined ? {} : { name: body.name }),
    ...(body.html_notes === undefined ? {} : { htmlNotes: checkedMarkup(body.html_notes) }),
    ...(body.completed === undefined ? {} : { completed: body.completed }),
    ...(body.assignee === undefined ? {} : { assigneeId: body.assignee }),
    ...(body.start_on === undefined ? {} : { startOn: body.start_on }),
    ...(body.due_on === undefined ? {} : { dueOn: body.due_on }),
    ...(body.tags === undefined ? {} : { tagIds: body.tags }),
    ...(body.custom_fields === undefined ? {} : { fieldValues: body.custom_fields }),
  });

  const api = new Hono<Variables>()
    .use(authenticated)
    .use(recorded)
    .use('/workspaces/:id/*', async (context, next) => {
      if (world.formerMemberIds.has(context.get('user').gid)) {
        throw new FakeAsanaError(403, 'workspace: Forbidden');
      }
      return next();
    })
    .get('/users/me', (context) => one(context, userResource(world, context.get('user'))))
    .get('/users/me/workspace_memberships', (context) =>
      many(context, [
        {
          gid: '1',
          resource_type: 'workspace_membership',
          workspace: { ...world.workspace, resource_type: 'workspace' },
          is_guest: context.get('user').isGuest,
        },
      ]),
    )
    .get('/users/me/notifications', (context) =>
      many(
        context,
        world.notifications
          .filter(({ userId, taskId }) => userId === context.get('user').gid && world.tasks.has(taskId))
          .map((notification) => {
            const task = world.task(notification.taskId);
            const actor = world.users.get(notification.createdById);
            return {
              gid: notification.gid,
              resource_type: 'notification',
              created_at: notification.createdAt,
              created_by: actor ? { gid: actor.gid, resource_type: 'user', name: actor.name } : null,
              is_read: notification.read,
              story_resource_subtype: notification.subtype,
              priority_classification: 'unclassified',
              story: null,
              work_objects: [{ gid: task.gid, resource_type: 'task', name: task.name }],
            };
          }),
      ),
    )
    .post('/users/me/notifications/:action{markRead|markUnread}', async (context) => {
      const body = await bodyOf(context, z.object({ workspace: z.string(), notification_gids: z.array(z.string()).min(1).max(50) }));
      const own = world.notifications.filter(
        ({ gid, userId }) => userId === context.get('user').gid && body.notification_gids.includes(gid),
      );
      own.forEach((notification) => {
        notification.read = context.req.param('action') === 'markRead';
      });
      const updated = new Set(own.map(({ gid }) => gid));
      return context.json({ data: { failed_gids: body.notification_gids.filter((gid) => !updated.has(gid)) } });
    })
    .get('/users', (context) =>
      many(
        context,
        [...world.users.values()].map((user) => userResource(world, user)),
      ),
    )
    .get('/workspaces/:id/teams', (context) =>
      many(
        context,
        [...world.teams.values()].map((team) => ({ ...team, resource_type: 'team' })),
      ),
    )
    .get('/workspaces/:id/tags', (context) =>
      many(
        context,
        [...world.tags.values()].map((tag) => ({ ...tag, resource_type: 'tag' })),
      ),
    )
    .get('/workspaces/:id/projects', (context) =>
      many(
        context,
        [...world.projects.values()]
          .filter((project) => world.canSeeProject(context.get('user').gid, project))
          .map((project) => projectResource(world, project)),
      ),
    )
    .get('/workspaces/:id/typeahead', (context) => {
      const words = (context.req.query('query') ?? '').toLowerCase().split(/\s+/);
      const matches = [...world.tasks.values()].filter(
        (task) => words.every((word) => task.name.toLowerCase().includes(word)) && world.canSeeTask(context.get('user').gid, task),
      );
      const count = Number(context.req.query('count') ?? 20);
      return context.json({
        data: matches.slice(0, count).map((task) => pickFields(taskOf(context, task), context.req.query('opt_fields'))),
      });
    })
    .get('/projects/:id', (context) => one(context, projectResource(world, visibleProject(context, context.req.param('id')))))
    .get('/projects/:id/sections', (context) =>
      many(
        context,
        visibleProject(context, context.req.param('id')).sections.map(({ gid, name }) => ({ gid, name, resource_type: 'section' })),
      ),
    )
    .get('/sections/:id/tasks', (context) => {
      const { project, section } = world.sectionOf(context.req.param('id'));
      visibleProject(context, project.gid);
      return many(
        context,
        recentTasks(
          context,
          section.taskIds.map((gid) => world.task(gid)),
        ),
      );
    })
    .post('/sections/:id/addTask', async (context) => {
      const body = await bodyOf(context, neighborBody.extend({ task: z.string() }));
      const { project, section } = world.sectionOf(context.req.param('id'));
      visibleProject(context, project.gid);
      visibleTask(context, body.task);
      world.addToProject(context.get('user').gid, body.task, project.gid, section.gid, {
        before: body.insert_before,
        after: body.insert_after,
      });
      return context.json({ data: {} });
    })
    .get('/tasks', (context) => {
      const projectId = context.req.query('project');
      if (projectId !== undefined) {
        const tasks = visibleProject(context, projectId).sections.flatMap(({ taskIds }) => taskIds.map((gid) => world.task(gid)));
        return many(context, recentTasks(context, tasks));
      }
      if (context.req.query('assignee') !== 'me' || context.req.query('workspace') === undefined) {
        throw new FakeAsanaError(400, 'You should specify one of workspace and assignee, project, section or tag');
      }
      const own = [...world.tasks.values()].filter(({ assigneeId }) => assigneeId === context.get('user').gid);
      return many(context, recentTasks(context, own));
    })
    .post('/tasks', async (context) => {
      const body = await bodyOf(context, taskBody);
      if (body.workspace === undefined && body.projects === undefined && body.parent === undefined) {
        throw new FakeAsanaError(400, 'You should specify one of workspace, parent, projects');
      }
      const changes = changesOf(body);
      const task = world.createTask(
        context.get('user').gid,
        { ...changes, name: body.name ?? '' },
        { projectId: body.projects?.[0], parentId: body.parent },
      );
      return one(context, taskOf(context, task), 201);
    })
    .get('/tasks/:id', (context) => one(context, taskOf(context, visibleTask(context, context.req.param('id')))))
    .put('/tasks/:id', async (context) => {
      const task = visibleTask(context, context.req.param('id'));
      return one(context, taskOf(context, world.updateTask(context.get('user').gid, task.gid, changesOf(await bodyOf(context, taskBody)))));
    })
    .delete('/tasks/:id', (context) => {
      world.deleteTask(context.get('user').gid, visibleTask(context, context.req.param('id')).gid);
      return context.json({ data: {} });
    })
    .get('/tasks/:id/subtasks', (context) =>
      many(
        context,
        visibleTask(context, context.req.param('id')).childIds.map((gid) => taskOf(context, world.task(gid))),
      ),
    )
    .post('/tasks/:id/setParent', async (context) => {
      const body = await bodyOf(context, neighborBody.extend({ parent: z.string().nullable() }));
      const task = visibleTask(context, context.req.param('id'));
      const parentId = body.parent === null ? null : visibleTask(context, body.parent).gid;
      world.setParent(context.get('user').gid, task.gid, parentId, { before: body.insert_before, after: body.insert_after });
      return one(context, taskOf(context, task));
    })
    .get('/tasks/:id/stories', (context) =>
      many(
        context,
        (world.storiesByTask.get(visibleTask(context, context.req.param('id')).gid) ?? []).flatMap((gid) => {
          const story = world.stories.get(gid);
          return story ? [storyResource(world, story)] : [];
        }),
      ),
    )
    .post('/tasks/:id/stories', async (context) => {
      const body = await bodyOf(context, z.object({ html_text: z.string() }));
      const task = visibleTask(context, context.req.param('id'));
      return one(context, storyResource(world, world.addComment(context.get('user').gid, task.gid, checkedMarkup(body.html_text))), 201);
    })
    .put('/stories/:id', async (context) => {
      const body = await bodyOf(context, z.object({ html_text: z.string() }));
      return one(
        context,
        storyResource(world, world.changeComment(context.get('user').gid, context.req.param('id'), checkedMarkup(body.html_text))),
      );
    })
    .delete('/stories/:id', (context) => {
      world.deleteComment(context.get('user').gid, context.req.param('id'));
      return context.json({ data: {} });
    })
    .get('/tasks/:id/:relation{dependencies|dependents}', (context) => {
      const task = visibleTask(context, context.req.param('id'));
      const related =
        context.req.param('relation') === 'dependencies'
          ? task.blockedByIds
          : [...world.tasks.values()].filter(({ blockedByIds }) => blockedByIds.includes(task.gid)).map(({ gid }) => gid);
      return many(
        context,
        related.filter((gid) => world.tasks.has(gid)).map((gid) => taskOf(context, world.task(gid))),
      );
    })
    .post(
      '/tasks/:id/:action{addProject|removeProject|addTag|removeTag|addFollowers|removeFollowers|addDependencies|removeDependencies}',
      async (context) => {
        const task = visibleTask(context, context.req.param('id'));
        const userId = context.get('user').gid;
        const body = await bodyOf(context, relationBody);
        switch (context.req.param('action')) {
          case 'addProject':
            world.addToProject(userId, task.gid, body.project ?? '', body.section, {
              before: body.insert_before,
              after: body.insert_after,
            });
            break;
          case 'removeProject':
            world.removeFromProject(userId, task.gid, body.project ?? '');
            break;
          case 'addTag':
            world.changeTask(userId, task.gid, (changed) => {
              changed.tagIds = [...new Set([...changed.tagIds, body.tag ?? ''])];
            });
            break;
          case 'removeTag':
            world.changeTask(userId, task.gid, (changed) => {
              changed.tagIds = changed.tagIds.filter((tagId) => tagId !== body.tag);
            });
            break;
          case 'addFollowers':
            world.changeTask(userId, task.gid, (changed) => {
              changed.followerIds = [...new Set([...changed.followerIds, ...(body.followers ?? [])])];
            });
            break;
          case 'removeFollowers':
            world.changeTask(userId, task.gid, (changed) => {
              changed.followerIds = changed.followerIds.filter((follower) => body.followers?.includes(follower) !== true);
            });
            break;
          case 'addDependencies':
            world.changeTask(userId, task.gid, (changed) => {
              changed.blockedByIds = [...new Set([...changed.blockedByIds, ...(body.dependencies ?? [])])];
            });
            break;
          case 'removeDependencies':
            world.changeTask(userId, task.gid, (changed) => {
              changed.blockedByIds = changed.blockedByIds.filter((gid) => body.dependencies?.includes(gid) !== true);
            });
            break;
        }
        return context.json({ data: {} });
      },
    )
    .get('/attachments', (context) => {
      const task = visibleTask(context, context.req.query('parent'));
      const attachments = [...world.attachments.values()].filter(({ taskId }) => taskId === task.gid);
      return many(
        context,
        attachments.map((attachment) => attachmentResource(attachment, publicUrl())),
      );
    })
    .post('/attachments', async (context) => {
      const form = z.object({ parent: z.string(), file: z.instanceof(File) }).parse(await context.req.parseBody());
      const task = visibleTask(context, form.parent);
      const attachment = world.addAttachment(context.get('user').gid, task.gid, {
        name: form.file.name,
        type: form.file.type,
        content: new Uint8Array(await form.file.arrayBuffer()),
      });
      return one(context, attachmentResource(attachment, publicUrl()));
    })
    .get('/attachments/:id', (context) => {
      const attachment = world.attachments.get(context.req.param('id'));
      if (!attachment) {
        throw new FakeAsanaError(404, 'attachment: Unknown object');
      }
      visibleTask(context, attachment.taskId);
      return one(context, attachmentResource(attachment, publicUrl()));
    })
    .get('/events', (context) => {
      const project = visibleProject(context, context.req.query('resource'));
      const sync = /^sync:(\d+)$/.exec(context.req.query('sync') ?? '')?.[1];
      if (sync === undefined) {
        const errors = [
          {
            message:
              'Sync token invalid or too old. If you are attempting to keep resources in sync, you must fetch the full dataset for this query now and use the new sync token for the next sync.',
          },
        ];
        return context.json({ errors, sync: `sync:${world.events.length}` }, 412);
      }
      let position = Number(sync);
      const data = [];
      for (; position < world.events.length && data.length < EVENTS_PER_PAGE; position += 1) {
        const logged = world.events[position];
        if (logged?.resourceIds.has(project.gid)) {
          data.push(logged.event);
        }
      }
      return context.json({ data, sync: `sync:${position}`, has_more: position < world.events.length });
    })
    .post('/webhooks', async (context) => {
      const body = await bodyOf(context, z.object({ resource: z.string(), target: z.string() }));
      visibleProject(context, body.resource);
      return context.json({ data: await subscribe(body.resource, body.target) }, 201);
    });

  api.onError((error, context) => {
    if (error instanceof FakeAsanaError) {
      return context.json({ errors: [{ message: error.message }] }, error.status);
    }
    return context.json({ errors: [{ message: error.message }] }, 400);
  });

  return api;
}

const relationBody = neighborBody.extend({
  project: z.string().optional(),
  section: z.string().optional(),
  tag: z.string().optional(),
  followers: z.array(z.string()).optional(),
  dependencies: z.array(z.string()).optional(),
});

function attachmentResource(attachment: { gid: string; name: string; createdAt: string }, publicUrl: string): Resource {
  const url = `${publicUrl}/files/${attachment.gid}`;
  return {
    gid: attachment.gid,
    resource_type: 'attachment',
    name: attachment.name,
    created_at: attachment.createdAt,
    download_url: url,
    view_url: url,
    permanent_url: `https://app.asana.com/app/asana/-/get_asset?asset_id=${attachment.gid}`,
  };
}

const ALLOWED_TAGS = new Set([
  'body',
  'strong',
  'em',
  'u',
  's',
  'code',
  'ol',
  'ul',
  'li',
  'a',
  'blockquote',
  'pre',
  'h1',
  'h2',
  'hr',
  'img',
  'table',
  'tr',
  'td',
]);

function checkedMarkup(markup: string): string {
  const open: string[] = [];
  for (const [, closing, tag = '', , selfClosing] of markup.matchAll(/<(\/?)([a-z0-9]+)((?:\s+[\w-]+="[^"<]*")*)\s*(\/?)>/g)) {
    if (!ALLOWED_TAGS.has(tag)) {
      throw new FakeAsanaError(400, `html_notes: XML is invalid: the tag ${tag} is not allowed`);
    }
    if (closing === '/') {
      if (open.pop() !== tag) {
        throw new FakeAsanaError(400, 'html_notes: XML is invalid: the tags are not balanced');
      }
    } else if (selfClosing !== '/') {
      open.push(tag);
    }
  }
  if (open.length > 0 || !markup.startsWith('<body>')) {
    throw new FakeAsanaError(400, 'html_notes: XML is invalid');
  }
  return markup;
}
