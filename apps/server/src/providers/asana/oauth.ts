import { z } from 'zod';
import type { Credentials, OAuthSupport } from '../port.ts';
import { ProviderError } from '../port.ts';

const EXPIRY_MARGIN_MS = 60_000;

const tokenAnswerSchema = z.object({ access_token: z.string(), expires_in: z.number(), refresh_token: z.string().nullish() });

export interface AsanaOAuthOptions {
  loginUrl: string;
  clientId: string;
  clientSecret: string;
}

type OAuthCredentials = Extract<Credentials, { kind: 'oauth' }>;

export interface AsanaOAuth extends OAuthSupport {
  refresh(credentials: OAuthCredentials): Promise<OAuthCredentials>;
}

export function asanaOAuth({ loginUrl, clientId, clientSecret }: AsanaOAuthOptions): AsanaOAuth {
  async function requestToken(parameters: Record<string, string>, previousRefreshToken: string): Promise<OAuthCredentials> {
    const response = await fetch(`${loginUrl}/-/oauth_token`, {
      method: 'POST',
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...parameters }),
    });
    if (!response.ok) {
      const failure = response.status >= 500 ? 'unavailable' : 'unauthorized';
      throw new ProviderError(failure, `Asana refused the sign-in with HTTP ${response.status}`);
    }
    const answer = tokenAnswerSchema.parse(await response.json());
    return {
      kind: 'oauth',
      accessToken: answer.access_token,
      refreshToken: answer.refresh_token ?? previousRefreshToken,
      expiresAt: Date.now() + answer.expires_in * 1000 - EXPIRY_MARGIN_MS,
    };
  }

  return {
    authorizeUrl({ redirectUrl, state, codeChallenge }) {
      const parameters = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUrl,
        response_type: 'code',
        state,
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
      });
      return `${loginUrl}/-/oauth_authorize?${parameters.toString()}`;
    },

    exchange({ code, redirectUrl, codeVerifier }) {
      return requestToken({ grant_type: 'authorization_code', code, redirect_uri: redirectUrl, code_verifier: codeVerifier }, '');
    },

    refresh({ refreshToken }) {
      return requestToken({ grant_type: 'refresh_token', refresh_token: refreshToken }, refreshToken);
    },
  };
}
