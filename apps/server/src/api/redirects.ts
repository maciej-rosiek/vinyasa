import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { CookieOptions } from 'hono/utils/cookie';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { SignInRefused, newToken } from '../auth/index.ts';
import type { PendingSignIn } from '../auth/index.ts';
import { CodeHostError } from '../code-hosts/port.ts';
import { ProviderError } from '../providers/port.ts';

const PENDING_COOKIE = 'vinyasa_pending';
const NOTICE_COOKIE = 'vinyasa_notice';
const PENDING_SECONDS = 600;
const NOTICE_SECONDS = 60;

const pendingSchema = z.object({ purpose: z.string(), state: z.string(), codeVerifier: z.string(), nonce: z.string() });

export interface Redirects {
  begin(context: Context, purpose: string): PendingSignIn;
  end(context: Context, purpose: string): PendingSignIn;
  to(context: Context, destination: () => Promise<string>, fallback?: string): Promise<Response>;
}

export function cookieFor(origin: string): CookieOptions {
  return { httpOnly: true, sameSite: 'Lax', secure: origin.startsWith('https:'), path: '/' };
}

export function redirectsWith(cookie: CookieOptions): Redirects {
  return {
    begin(context, purpose) {
      const pending = { state: newToken(), codeVerifier: newToken(), nonce: newToken() };
      setCookie(context, PENDING_COOKIE, JSON.stringify({ purpose, ...pending }), { ...cookie, maxAge: PENDING_SECONDS });
      return pending;
    },

    end(context, purpose) {
      const pending = pendingSchema.safeParse(parsedCookie(context)).data;
      deleteCookie(context, PENDING_COOKIE, cookie);
      if (pending?.purpose !== purpose || context.req.query('state') !== pending.state) {
        throw new SignInRefused('The sign-in took too long. Try it again');
      }
      return pending;
    },

    async to(context, destination, fallback = '/') {
      try {
        return context.redirect(await destination());
      } catch (error) {
        const isExpected = error instanceof SignInRefused || error instanceof ProviderError || error instanceof CodeHostError;
        if (!isExpected) {
          console.warn('a sign-in failed', error);
        }
        setCookie(context, NOTICE_COOKIE, isExpected ? error.message : 'The sign-in did not work. Try it again', {
          ...cookie,
          httpOnly: false,
          maxAge: NOTICE_SECONDS,
        });
        return context.redirect(fallback);
      }
    },
  };
}

export function challengeOf(codeVerifier: string): string {
  return createHash('sha256').update(codeVerifier).digest('base64url');
}

function parsedCookie(context: Context): unknown {
  try {
    return JSON.parse(getCookie(context, PENDING_COOKIE) ?? 'null');
  } catch {
    return null;
  }
}
