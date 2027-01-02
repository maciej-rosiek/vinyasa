import {
  HOME,
  invitationTokenSchema,
  newInvitationSchema,
  newWorkspaceSchema,
  personChangesSchema,
  roleChangeSchema,
  workspaceChangesSchema,
} from '@vinyasa/core';
import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import { createMiddleware } from 'hono/factory';
import type { Auth } from '../auth/index.ts';
import type { SyncEngine } from '../sync/index.ts';
import type { Team, Workspaces } from '../workspaces/index.ts';
import { SESSION_COOKIE } from './sign-in.ts';

export interface WorkspaceRoutesOptions {
  auth: Auth;
  workspaces: Workspaces;
  team: Team;
  engine: SyncEngine;
}

export function workspaceRoutes({ auth, workspaces, team, engine }: WorkspaceRoutesOptions) {
  const signedIn = createMiddleware<{ Variables: { personId: string } }>(async (context, next) => {
    const session = await auth.sessions.find(getCookie(context, SESSION_COOKIE));
    if (!session) {
      return context.json({ message: 'You are signed out' }, 401);
    }
    context.set('personId', session.personId);
    return next();
  });
  const announce = (personId: string) => engine.announceSession({ providerId: HOME, userId: personId });

  return new Hono<{ Variables: { personId: string } }>()
    .post('/invitation', async (context) => {
      const { token } = invitationTokenSchema.parse(await context.req.json());
      const preview = await team.preview(token);
      return preview
        ? context.json(preview)
        : context.json({ message: 'This invitation was already used, taken back, or it is too old' }, 404);
    })

    .use(signedIn)

    .get('/', async (context) => context.json(await workspaces.overviewOf(context.get('personId'))))

    .post('/', async (context) => {
      const workspace = newWorkspaceSchema.parse(await context.req.json());
      return context.json({ key: await team.create(context.get('personId'), workspace) });
    })

    .post('/join', async (context) => {
      const { token } = invitationTokenSchema.parse(await context.req.json());
      return context.json({ key: await team.join(context.get('personId'), token) });
    })

    .put('/person', async (context) => {
      const { name } = personChangesSchema.parse(await context.req.json());
      await team.renamePerson(context.get('personId'), name);
      return context.body(null, 204);
    })

    .post('/:key/open', async (context) => {
      const personId = context.get('personId');
      if (!(await workspaces.open(personId, context.req.param('key')))) {
        return context.json({ message: 'This workspace is not available' }, 403);
      }
      announce(personId);
      return context.body(null, 204);
    })

    .post('/:key/close', async (context) => {
      await workspaces.close(context.get('personId'), context.req.param('key'));
      announce(context.get('personId'));
      return context.body(null, 204);
    })

    .get('/:key', async (context) => context.json(await team.details(context.get('personId'), context.req.param('key'))))

    .put('/:key', async (context) => {
      const { name } = workspaceChangesSchema.parse(await context.req.json());
      await team.rename(context.get('personId'), context.req.param('key'), name);
      return context.body(null, 204);
    })

    .delete('/:key', async (context) => {
      await team.delete(context.get('personId'), context.req.param('key'));
      return context.body(null, 204);
    })

    .post('/:key/invitations', async (context) => {
      const invitation = newInvitationSchema.parse(await context.req.json());
      return context.json(await team.invite(context.get('personId'), context.req.param('key'), invitation));
    })

    .delete('/:key/invitations/:id', async (context) => {
      await team.takeBack(context.get('personId'), context.req.param('key'), context.req.param('id'));
      return context.body(null, 204);
    })

    .put('/:key/members/:id', async (context) => {
      const { role } = roleChangeSchema.parse(await context.req.json());
      await team.changeRole(context.get('personId'), context.req.param('key'), context.req.param('id'), role);
      return context.body(null, 204);
    })

    .delete('/:key/members/:id', async (context) => {
      await team.removeMember(context.get('personId'), context.req.param('key'), context.req.param('id'));
      return context.body(null, 204);
    });
}
