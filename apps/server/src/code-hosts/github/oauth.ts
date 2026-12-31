import { z } from 'zod';
import type { Credentials, OAuthCredentials, RefreshingOAuth } from '../../providers/port.ts';
import { CodeHostError } from '../port.ts';

const EXPIRY_MARGIN_MS = 300_000;

const tokenSchema = z.object({ access_token: z.string(), expires_in: z.number().optional(), refresh_token: z.string().optional() });

export interface GitHubOAuthOptions {
  url: string;
  clientId: string;
  clientSecret: string;
}

export function gitHubOAuth({ url, clientId, clientSecret }: GitHubOAuthOptions): RefreshingOAuth {
  async function requestToken(parameters: Record<string, string>): Promise<Credentials> {
    const answer = await fetch(`${url}/login/oauth/access_token`, {
      method: 'POST',
      headers: { accept: 'application/json', 'user-agent': 'vinyasa' },
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...parameters }),
    }).catch(() => {
      throw new CodeHostError('unavailable', 'GitHub did not answer');
    });
    if (answer.status >= 500) {
      throw new CodeHostError('unavailable', `GitHub answered with HTTP ${answer.status}`);
    }
    const { data } = tokenSchema.safeParse(await answer.json().catch(() => null));
    if (!data) {
      throw new CodeHostError('unauthorized', 'GitHub did not accept the connection');
    }
    const { access_token: accessToken, refresh_token: refreshToken, expires_in: seconds } = data;
    return refreshToken === undefined || seconds === undefined
      ? { kind: 'token', token: accessToken }
      : { kind: 'oauth', accessToken, refreshToken, expiresAt: Date.now() + seconds * 1000 - EXPIRY_MARGIN_MS };
  }

  return {
    authorizeUrl({ redirectUrl, state, codeChallenge }) {
      const parameters = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUrl,
        state,
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
      });
      return `${url}/login/oauth/authorize?${parameters.toString()}`;
    },

    exchange({ code, redirectUrl, codeVerifier }) {
      return requestToken({ code, redirect_uri: redirectUrl, code_verifier: codeVerifier });
    },

    async refresh({ refreshToken }): Promise<OAuthCredentials> {
      const refreshed = await requestToken({ grant_type: 'refresh_token', refresh_token: refreshToken });
      return refreshed.kind === 'oauth'
        ? refreshed
        : { kind: 'oauth', accessToken: refreshed.token, refreshToken, expiresAt: Number.MAX_SAFE_INTEGER };
    },
  };
}
