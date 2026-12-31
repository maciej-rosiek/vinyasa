import type { SignInMethodInfo } from '@vinyasa/core';
import {
  allowInsecureRequests,
  authorizationCodeGrant,
  buildAuthorizationUrl,
  calculatePKCECodeChallenge,
  discovery,
  fetchUserInfo,
  refreshTokenGrant,
  ResponseBodyError,
} from 'openid-client';
import type { Configuration } from 'openid-client';
import type { OpenIdConfig } from '../config/index.ts';
import type { RedirectMethod } from './identity.ts';
import { SignInRefused } from './identity.ts';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

export function openIdMethod(config: OpenIdConfig, kind: SignInMethodInfo['kind'] = 'openid'): RedirectMethod {
  let discovered: Promise<Configuration> | undefined;

  function issuer(): Promise<Configuration> {
    const url = new URL(config.issuer);
    const options = LOCAL_HOSTS.has(url.hostname) ? { execute: [allowInsecureRequests] } : {};
    discovered ??= discovery(url, config.id, config.secret, undefined, options).catch((error: unknown) => {
      discovered = undefined;
      throw error;
    });
    return discovered;
  }

  return {
    info: { id: config.key, label: config.label, kind },

    async begin(redirectUrl, { state, codeVerifier, nonce }) {
      const url = buildAuthorizationUrl(await issuer(), {
        redirect_uri: redirectUrl,
        scope: config.rechecks ? 'openid email profile offline_access' : 'openid email profile',
        state,
        nonce,
        code_challenge: await calculatePKCECodeChallenge(codeVerifier),
        code_challenge_method: 'S256',
      });
      return url.href;
    },

    async finish(callback, redirectUrl, { state, codeVerifier, nonce }) {
      const configuration = await issuer();
      const currentUrl = new URL(redirectUrl);
      currentUrl.search = callback.search;
      const tokens = await authorizationCodeGrant(configuration, currentUrl, {
        expectedState: state,
        expectedNonce: nonce,
        pkceCodeVerifier: codeVerifier,
        idTokenExpected: true,
      });
      const claims = tokens.claims();
      if (!claims) {
        throw new SignInRefused(`${config.label} sent no identity`);
      }
      const profile = typeof claims.email === 'string' ? claims : await fetchUserInfo(configuration, tokens.access_token, claims.sub);
      if (typeof profile.email !== 'string') {
        throw new SignInRefused(`${config.label} did not share an email address`);
      }
      return {
        method: config.key,
        subject: claims.sub,
        email: profile.email,
        emailVerified: profile.email_verified === true || config.trustEmail,
        name: typeof profile.name === 'string' ? profile.name : profile.email,
        refreshToken: config.rechecks ? tokens.refresh_token : undefined,
      };
    },

    async recheck(refreshToken) {
      try {
        const tokens = await refreshTokenGrant(await issuer(), refreshToken);
        return { active: true, refreshToken: tokens.refresh_token ?? refreshToken };
      } catch (error) {
        if (error instanceof ResponseBodyError && error.error === 'invalid_grant') {
          return { active: false };
        }
        throw error;
      }
    },
  };
}
