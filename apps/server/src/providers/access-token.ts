import type { Credentials, RefreshingOAuth } from './port.ts';

export function accessTokenSource(
  initial: Credentials,
  save: (credentials: Credentials) => Promise<void>,
  oauth: RefreshingOAuth | null,
): () => Promise<string> {
  let credentials = initial;
  let refreshing: Promise<string> | undefined;

  async function refresh(): Promise<string> {
    if (credentials.kind !== 'oauth' || !oauth) {
      return credentials.kind === 'token' ? credentials.token : credentials.accessToken;
    }
    const refreshed = await oauth.refresh(credentials);
    credentials = refreshed;
    await save(refreshed);
    return refreshed.accessToken;
  }

  return async () => {
    if (credentials.kind === 'token') {
      return credentials.token;
    }
    if (credentials.expiresAt > Date.now()) {
      return credentials.accessToken;
    }
    refreshing ??= refresh().finally(() => {
      refreshing = undefined;
    });
    return refreshing;
  };
}
