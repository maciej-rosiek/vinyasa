import type { AgentAccess } from '@vinyasa/core';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { setCookie } from 'hono/cookie';
import { cors } from 'hono/cors';
import { createHash, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { AgentAppRefused, registrationSchema } from './apps.ts';
import type { AgentApp, AgentApps } from './apps.ts';
import { acceptsRedirect } from './redirect-urls.ts';
import { REQUEST_SECONDS } from './requests.ts';
import { RateLimit } from './rate-limit.ts';
import type { AgentRequests, PendingRequest } from './requests.ts';
import { ACCESS_TOKEN_SECONDS } from './tokens.ts';
import type { AgentTokens, IssuedTokens } from './tokens.ts';

const MAX_STATE_LENGTH = 4_000;
const REGISTRATIONS_PER_MINUTE = 60;
const AUTHORIZATIONS_PER_MINUTE = 300;

export const REQUEST_COOKIE = 'vinyasa_agent';
export const APPROVE_PATH = '/connect-agent';
export const SCOPES: AgentAccess[] = ['read', 'write'];

const MAX_BODY_BYTES = 64_000;
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;

const codeGrantSchema = z.object({
  grant_type: z.literal('authorization_code'),
  client_id: z.string(),
  code: z.string(),
  redirect_uri: z.string().optional(),
  code_verifier: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/),
  resource: z.string().optional(),
});
const refreshGrantSchema = z.object({
  grant_type: z.literal('refresh_token'),
  client_id: z.string(),
  refresh_token: z.string(),
  resource: z.string().optional(),
});
const grantSchema = z.discriminatedUnion('grant_type', [codeGrantSchema, refreshGrantSchema]);
const revocationSchema = z.object({ client_id: z.string(), token: z.string() });

export interface OAuthOptions {
  origin: string;
  apps: AgentApps;
  requests: AgentRequests;
  tokens: AgentTokens;
}

export function resourceUrlOf(origin: string): string {
  return `${origin}/mcp`;
}

export function oauthMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/oauth/token`,
    registration_endpoint: `${origin}/oauth/register`,
    revocation_endpoint: `${origin}/oauth/revoke`,
    scopes_supported: SCOPES,
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    revocation_endpoint_auth_methods_supported: ['none'],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
  };
}

export function oauthRoutes({ origin, apps, requests, tokens }: OAuthOptions): Hono {
  const isForUs = (resource: string | undefined) => resource === undefined || resource.replace(/\/$/, '') === resourceUrlOf(origin);

  const registrations = new RateLimit(REGISTRATIONS_PER_MINUTE);
  const authorizations = new RateLimit(AUTHORIZATIONS_PER_MINUTE);

  return new Hono()
    .get('/authorize', async (context) => {
      if (!authorizations.accepts()) {
        return refusedPage(context, 'Too many apps ask at the moment. Try it again in a minute');
      }
      const query = (name: string) => context.req.query(name);
      let app: AgentApp;
      try {
        app = await apps.find(query('client_id') ?? '');
      } catch (error) {
        if (error instanceof AgentAppRefused) {
          return refusedPage(context, error.message);
        }
        throw error;
      }
      const redirectUrl = query('redirect_uri') ?? (app.redirectUrls.length === 1 ? app.redirectUrls[0] : undefined);
      if (redirectUrl === undefined || !acceptsRedirect(app.redirectUrls, redirectUrl)) {
        return refusedPage(context, `${app.name} asked to return to an address that it did not register`);
      }
      const state = query('state') ?? null;
      const refuse = (error: string, description: string) =>
        app.host === null
          ? refusedPage(context, description)
          : context.redirect(returnUrl(origin, { redirectUrl, state }, { error, error_description: description }));
      if (state !== null && state.length > MAX_STATE_LENGTH) {
        return refusedPage(context, `${app.name} sent a state that is too long`);
      }
      const codeChallenge = query('code_challenge') ?? '';
      if (query('response_type') !== 'code') {
        return refuse('unsupported_response_type', 'Only the response type code is supported');
      }
      if (!CHALLENGE.test(codeChallenge) || query('code_challenge_method') !== 'S256') {
        return refuse('invalid_request', 'A code challenge with the method S256 is needed');
      }
      if (!isForUs(query('resource'))) {
        return refuse('invalid_target', 'This server has no such resource');
      }
      const id = await requests.start({
        appId: app.id,
        appName: app.name,
        appHost: app.host,
        redirectUrl,
        codeChallenge,
        state,
        access: accessOf(query('scope')),
      });
      setCookie(context, REQUEST_COOKIE, id, {
        httpOnly: true,
        sameSite: 'Lax',
        secure: origin.startsWith('https:'),
        path: '/',
        maxAge: REQUEST_SECONDS,
      });
      return context.redirect(APPROVE_PATH);
    })

    .use(cors({ origin: '*', allowMethods: ['POST'], allowHeaders: ['content-type', 'authorization', 'mcp-protocol-version'] }))
    .use(bodyLimit({ maxSize: MAX_BODY_BYTES }))
    .use(async (context, next) => {
      await next();
      context.header('cache-control', 'no-store');
    })

    .post('/register', async (context) => {
      if (!registrations.accepts()) {
        context.header('retry-after', '60');
        return context.json(
          { error: 'temporarily_unavailable', error_description: 'Too many registrations. Try it again in a minute' },
          429,
        );
      }
      const registration = registrationSchema.safeParse(await context.req.json().catch(() => null));
      if (!registration.success) {
        const isRedirectProblem = registration.error.issues.some(({ path }) => path[0] === 'redirect_uris');
        return problem(context, isRedirectProblem ? 'invalid_redirect_uri' : 'invalid_client_metadata', 'The registration is not valid');
      }
      try {
        const { id, name, redirectUrls } = await apps.register(registration.data);
        return context.json(
          {
            client_id: id,
            client_id_issued_at: Math.floor(Date.now() / 1_000),
            client_name: name,
            redirect_uris: redirectUrls,
            grant_types: ['authorization_code', 'refresh_token'],
            response_types: ['code'],
            token_endpoint_auth_method: 'none',
          },
          201,
        );
      } catch (error) {
        if (error instanceof AgentAppRefused) {
          return problem(context, 'invalid_client_metadata', error.message);
        }
        throw error;
      }
    })

    .post('/token', async (context) => {
      const body = await context.req.parseBody();
      if (body.grant_type !== 'authorization_code' && body.grant_type !== 'refresh_token') {
        return problem(context, 'unsupported_grant_type', 'Only authorization_code and refresh_token are supported');
      }
      const grant = grantSchema.safeParse(body).data;
      if (!grant) {
        return problem(context, 'invalid_request', 'A parameter is missing or not valid');
      }
      if (!isForUs(grant.resource)) {
        return problem(context, 'invalid_target', 'This server has no such resource');
      }
      const issued =
        grant.grant_type === 'refresh_token'
          ? await tokens.refresh(grant.refresh_token, grant.client_id)
          : await tokens.redeemCode(
              grant.code,
              grant.client_id,
              ({ redirectUrl, codeChallenge }) =>
                (grant.redirect_uri === undefined || grant.redirect_uri === redirectUrl) &&
                isVerifierOf(grant.code_verifier, codeChallenge),
            );
      return issued ? context.json(tokenAnswer(issued)) : problem(context, 'invalid_grant', 'The grant is not valid any more');
    })

    .post('/revoke', async (context) => {
      const revocation = revocationSchema.safeParse(await context.req.parseBody()).data;
      if (!revocation) {
        return problem(context, 'invalid_request', 'A parameter is missing');
      }
      await tokens.revoke(revocation.token, revocation.client_id);
      return context.body(null, 200);
    });
}

export function returnUrl(
  origin: string,
  { redirectUrl, state }: Pick<PendingRequest, 'redirectUrl' | 'state'>,
  answer: Record<string, string>,
): string {
  const url = new URL(redirectUrl);
  Object.entries({ ...answer, ...(state === null ? {} : { state }), iss: origin }).forEach(([name, value]) =>
    url.searchParams.set(name, value),
  );
  return url.href;
}

function accessOf(scope: string | undefined): AgentAccess {
  const wanted = (scope ?? '').split(' ');
  return wanted.includes('read') && !wanted.includes('write') ? 'read' : 'write';
}

function tokenAnswer({ accessToken, refreshToken, access }: IssuedTokens) {
  return {
    access_token: accessToken,
    token_type: 'Bearer',
    expires_in: ACCESS_TOKEN_SECONDS,
    refresh_token: refreshToken,
    scope: scopesOf(access).join(' '),
  };
}

export function scopesOf(access: AgentAccess): AgentAccess[] {
  return access === 'write' ? SCOPES : ['read'];
}

function isVerifierOf(verifier: string, challenge: string): boolean {
  const actual = createHash('sha256').update(verifier).digest('base64url');
  return actual.length === challenge.length && timingSafeEqual(Buffer.from(actual), Buffer.from(challenge));
}

function problem(context: Context, error: string, description: string): Response {
  return context.json({ error, error_description: description }, 400);
}

function refusedPage(context: Context, reason: string): Response {
  return context.text(`The agent could not be connected.\n\n${reason}.`, 400);
}
