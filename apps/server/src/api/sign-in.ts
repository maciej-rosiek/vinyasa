import { HOME } from '@vinyasa/core';
import type { SessionAnswer, SignInOptions } from '@vinyasa/core';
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
import { providerInfoOf } from '../workspaces/index.ts';
import type { Workspaces } from '../workspaces/index.ts';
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

export interface SignInRoutesOptions {
  config: Config;
  auth: Auth;
  accounts: Accounts;
  workspaces: Workspaces;
  codeAccounts: CodeAccounts | null;
}

export function signInRoutes({ config, auth, accounts, workspaces, codeAccounts }: SignInRoutesOptions): Hono {
  const { people, sessions, signIns, methods, emailLinks } = auth;
  const { origin, asana, agents } = config;
  const cookie = cookieFor(origin);
  const redirects = redirectsWith(cookie);

  const currentSession = (context: Context) => sessions.find(getCookie(context, SESSION_COOKIE));

  async function startSession(context: Context, personId: string): Promise<void> {
    setCookie(context, SESSION_COOKIE, await sessions.start(personId), { ...cookie, maxAge: sessions.days * DAY_SECONDS });
  }

  const landing = (context: Context) => (getCookie(context, REQUEST_COOKIE) === undefined ? '/' : APPROVE_PATH);

  async function signIn(context: Context, identity: Identity): Promise<void> {
    const personId = await people.signIn(identity);
    await signIns.record(personId, identity.method, identity.refreshToken);
    await startSession(context, personId);
  }

  async function connect(context: Context, provider: Provider, credentials: Credentials): Promise<void> {
    const session = await currentSession(context);
    if (!session && !asana.signIn) {
      throw new SignInRefused('Sign in first, then connect your account');
    }
    const account = await accounts.signIn(provider.id, credentials);
    const { user } = account;
    if (!workspaces.mayUse(provider, account)) {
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
    await workspaces.connect(personId, provider, account);
    if (!session) {
      await signIns.record(personId, provider.id, undefined);
      await startSession(context, personId);
    }
  }

  async function sessionAnswer(context: Context): Promise<SessionAnswer> {
    const session = await currentSession(context);
    const person = session && (await people.find(session.personId));
    if (!session || !person) {
      return { state: 'signedOut', options: signInOptions() };
    }
    const open = await workspaces.openOf(person.id);
    if (!open.some(({ isConnected }) => isConnected)) {
      return { state: 'unconnected', person, overview: await workspaces.overviewOf(person.id) };
    }
    return {
      state: 'connected',
      session: {
        person,
        workspaces: open,
        hasAgents: agents.oauth || agents.tokens,
        codeHost: codeAccounts && (await codeAccounts.infoFor({ providerId: HOME, userId: person.id })),
      },
    };
  }

  function signInOptions(): SignInOptions {
    const providers = asana.signIn ? workspaces.connectable().map(providerInfoOf) : [];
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

function connecting({ id }: Provider): string {
  return `connect:${id}`;
}

function signInCallback(origin: string, methodId: string): string {
  return `${origin}/api/sign-in/with/${methodId}/callback`;
}

function connectCallback(origin: string, providerId: string): string {
  return `${origin}/api/connect/${providerId}/callback`;
}
