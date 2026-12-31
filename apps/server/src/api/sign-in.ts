import type { Person, ProviderInfo, SessionAnswer, SignInOptions } from '@vinyasa/core';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { z } from 'zod';
import { APPROVE_PATH, REQUEST_COOKIE } from '../agents/index.ts';
import { SignInRefused } from '../auth/index.ts';
import type { Auth, Identity } from '../auth/index.ts';
import type { Config } from '../config/index.ts';
import type { Credentials, Provider } from '../providers/port.ts';
import type { Accounts, CodeAccounts } from '../sync/index.ts';
import { challengeOf, cookieFor, redirectsWith } from './redirects.ts';

export const SESSION_COOKIE = 'vinyasa_session';
const DAY_SECONDS = 86_400;

const emailSchema = z.object({
  email: z
    .email()
    .max(320)
    .transform((email) => email.toLowerCase()),
});
const tokenSchema = z.object({ token: z.string().trim().min(1).max(1000) });
const workspaceSchema = z.object({ workspaceId: z.string() });

export interface SignInRoutesOptions {
  config: Config;
  auth: Auth;
  accounts: Accounts;
  codeAccounts: CodeAccounts | null;
}

export function signInRoutes({ config, auth, accounts, codeAccounts }: SignInRoutesOptions): Hono {
  const { people, sessions, signIns, methods, emailLinks } = auth;
  const { origin, asana, agents } = config;
  const cookie = cookieFor(origin);
  const redirects = redirectsWith(cookie);

  const currentSession = (context: Context) => sessions.find(getCookie(context, SESSION_COOKIE));

  async function startSession(context: Context, personId: string, providerId: string | null): Promise<void> {
    setCookie(context, SESSION_COOKIE, await sessions.start(personId, providerId), { ...cookie, maxAge: sessions.days * DAY_SECONDS });
  }

  const landing = (context: Context) => (getCookie(context, REQUEST_COOKIE) === undefined ? '/' : APPROVE_PATH);

  async function signIn(context: Context, identity: Identity): Promise<void> {
    const personId = await people.signIn(identity);
    await signIns.record(personId, identity.method, identity.refreshToken);
    const links = await Promise.all(accounts.providers().map(async ({ id }) => ((await people.connection(personId, id)) ? [id] : [])));
    await startSession(context, personId, links.flat()[0] ?? null);
  }

  async function connect(context: Context, provider: Provider, credentials: Credentials): Promise<void> {
    const session = await currentSession(context);
    if (!session && !asana.signIn) {
      throw new SignInRefused('Sign in first, then connect your account');
    }
    const { user, workspaces } = await accounts.signIn(provider.id, credentials);
    const [workspace] = allowedWorkspaces(workspaces, asana.workspaces);
    if (!workspace) {
      throw new SignInRefused('Your account is not in a workspace that may use this server');
    }
    const personId =
      session?.personId ??
      (await people.signIn({
        method: provider.id,
        subject: user.id,
        email: user.email ?? `${user.id}@${provider.id}`,
        emailVerified: false,
        name: user.name,
      }));
    await people.connect(personId, provider.id, { userId: user.id, workspaceId: workspace.id });
    const token = getCookie(context, SESSION_COOKIE);
    if (session && token !== undefined) {
      await sessions.useProvider(token, provider.id);
    } else {
      await signIns.record(personId, provider.id, undefined);
      await startSession(context, personId, provider.id);
    }
  }

  async function sessionAnswer(context: Context): Promise<SessionAnswer> {
    const session = await currentSession(context);
    const person = session && (await people.find(session.personId));
    if (!session || !person) {
      return { state: 'signedOut', options: signInOptions() };
    }
    return (await connectedAnswer(session, person)) ?? { state: 'unconnected', person, providers: accounts.providers().map(infoOf) };
  }

  async function connectedAnswer(
    { personId, providerId }: { personId: string; providerId: string | null },
    person: Person,
  ): Promise<SessionAnswer | null> {
    const link = providerId === null ? null : await people.connection(personId, providerId);
    if (providerId === null || !link || !(await accounts.isActive(providerId, link.userId))) {
      return null;
    }
    const profile = await accounts.profile(providerId, link.userId);
    const workspaces = allowedWorkspaces(profile?.workspaces ?? [], asana.workspaces);
    const workspace = workspaces.find(({ id }) => id === link.workspaceId);
    if (!workspace) {
      return null;
    }
    const { id, name } = accounts.provider(providerId);
    return {
      state: 'connected',
      session: {
        person,
        userId: link.userId,
        provider: { id, name },
        workspace,
        workspaces,
        hasAgents: agents.oauth || agents.tokens,
        codeHost: codeAccounts && (await codeAccounts.infoFor({ providerId, userId: link.userId })),
      },
    };
  }

  function signInOptions(): SignInOptions {
    const providers = asana.signIn ? accounts.providers().map(infoOf) : [];
    const oauthProviders = providers.filter(({ oauth }) => oauth).map(({ id, name }) => ({ id, label: name, kind: 'provider' as const }));
    return {
      methods: [...[...methods.values()].map(({ info }) => info), ...oauthProviders],
      email: emailLinks !== null,
      tokenProviders: providers.filter(({ token }) => token !== null),
      demoToken: config.demoToken,
    };
  }

  return new Hono()
    .get('/session', async (context) => context.json(await sessionAnswer(context)))

    .delete('/session', async (context) => {
      const token = getCookie(context, SESSION_COOKIE);
      if (token !== undefined) {
        await sessions.end(token);
      }
      deleteCookie(context, SESSION_COOKIE, cookie);
      return context.body(null, 204);
    })

    .post('/session/workspace', async (context) => {
      const { workspaceId } = workspaceSchema.parse(await context.req.json());
      const answer = await sessionAnswer(context);
      const session = await currentSession(context);
      if (!session || answer.state !== 'connected' || !answer.session.workspaces.some(({ id }) => id === workspaceId)) {
        return context.json({ message: 'This workspace is not available' }, 403);
      }
      await people.connect(session.personId, answer.session.provider.id, { userId: answer.session.userId, workspaceId });
      return context.body(null, 204);
    })

    .post('/sign-in/email', async (context) => {
      const { email } = emailSchema.parse(await context.req.json());
      if (!emailLinks) {
        return context.json({ message: 'This server sends no sign-in links' }, 404);
      }
      if (people.isAllowed(email, true)) {
        await emailLinks.send(email);
      }
      return context.body(null, 204);
    })

    .post('/sign-in/email/redeem', async (context) => {
      const { token } = tokenSchema.parse(await context.req.json());
      const identity = await emailLinks?.redeem(token);
      if (!identity) {
        return context.json({ message: 'This link was already used, or it is too old' }, 400);
      }
      await signIn(context, identity);
      return context.json({ path: landing(context) });
    })

    .get('/sign-in/with/:method', (context) => {
      const method = methods.get(context.req.param('method'));
      if (!method) {
        return context.notFound();
      }
      return redirects.to(context, () => method.begin(signInCallback(origin, method.info.id), redirects.begin(context, method.info.id)));
    })

    .get('/sign-in/with/:method/callback', (context) => {
      const method = methods.get(context.req.param('method'));
      if (!method) {
        return context.notFound();
      }
      return redirects.to(context, async () => {
        const pending = redirects.end(context, method.info.id);
        const identity = await method.finish(new URL(context.req.url), signInCallback(origin, method.info.id), pending);
        await signIn(context, identity);
        return landing(context);
      });
    })

    .get('/connect/:provider', (context) => {
      const provider = accounts.find(context.req.param('provider'));
      if (!provider?.oauth) {
        return context.notFound();
      }
      const { state, codeVerifier } = redirects.begin(context, connecting(provider));
      const codeChallenge = challengeOf(codeVerifier);
      return context.redirect(provider.oauth.authorizeUrl({ redirectUrl: connectCallback(origin, provider.id), state, codeChallenge }));
    })

    .get('/connect/:provider/callback', (context) => {
      const provider = accounts.find(context.req.param('provider'));
      const oauth = provider?.oauth;
      if (!provider || !oauth) {
        return context.notFound();
      }
      return redirects.to(context, async () => {
        const { codeVerifier } = redirects.end(context, connecting(provider));
        const code = context.req.query('code');
        if (code === undefined) {
          throw new SignInRefused(`${provider.name} did not confirm the connection`);
        }
        const credentials = await oauth.exchange({ code, redirectUrl: connectCallback(origin, provider.id), codeVerifier });
        await connect(context, provider, credentials);
        return landing(context);
      });
    })

    .post('/connect/:provider/token', async (context) => {
      const { token } = tokenSchema.parse(await context.req.json());
      const provider = accounts.find(context.req.param('provider'));
      if (!provider?.token) {
        return context.notFound();
      }
      await connect(context, provider, { kind: 'token', token });
      return context.body(null, 204);
    });
}

function allowedWorkspaces<T extends { id: string }>(workspaces: T[], allowed: string[]): T[] {
  return allowed.length === 0 ? workspaces : workspaces.filter(({ id }) => allowed.includes(id));
}

function connecting({ id }: Provider): string {
  return `connect:${id}`;
}

function signInCallback(origin: string, methodId: string): string {
  return `${origin}/api/sign-in/with/${methodId}/callback`;
}

function connectCallback(origin: string, providerId: string): string {
  return `${origin}/api/connect/${providerId}/callback`;
}

function infoOf({ id, name, oauth, token }: Provider): ProviderInfo {
  return { id, name, oauth: oauth !== null, token };
}
