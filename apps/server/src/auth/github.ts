import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { ClientConfig } from '../config/index.ts';
import type { RedirectMethod } from './identity.ts';
import { SignInRefused } from './identity.ts';

const PUBLIC_GITHUB = 'https://github.com';

const tokenSchema = z.object({ access_token: z.string() });
const userSchema = z.object({ id: z.number(), login: z.string(), name: z.string().nullish() });
const emailsSchema = z.array(z.object({ email: z.string(), primary: z.boolean(), verified: z.boolean() }));

export function gitHubMethod({ id, secret, url }: ClientConfig & { url: string }): RedirectMethod {
  const apiUrl = url === PUBLIC_GITHUB ? 'https://api.github.com' : `${url}/api/v3`;

  async function read<T extends z.ZodType>(path: string, schema: T, token: string): Promise<z.output<T>> {
    const answer = await fetch(`${apiUrl}${path}`, {
      headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${token}`, 'user-agent': 'vinyasa' },
    });
    if (!answer.ok) {
      throw new SignInRefused(`GitHub answered with HTTP ${answer.status}`);
    }
    return schema.parse(await answer.json());
  }

  return {
    info: { id: 'github', label: 'GitHub', kind: 'github' },

    async begin(redirectUrl, { state, codeVerifier }) {
      const parameters = new URLSearchParams({
        client_id: id,
        redirect_uri: redirectUrl,
        scope: 'read:user user:email',
        state,
        code_challenge: createHash('sha256').update(codeVerifier).digest('base64url'),
        code_challenge_method: 'S256',
      });
      return `${url}/login/oauth/authorize?${parameters.toString()}`;
    },

    async finish(callback, redirectUrl, { state, codeVerifier }) {
      const code = callback.searchParams.get('code');
      if (code === null || callback.searchParams.get('state') !== state) {
        throw new SignInRefused('GitHub did not confirm the sign-in');
      }
      const answer = await fetch(`${url}/login/oauth/access_token`, {
        method: 'POST',
        headers: { accept: 'application/json' },
        body: new URLSearchParams({ client_id: id, client_secret: secret, code, redirect_uri: redirectUrl, code_verifier: codeVerifier }),
      });
      const token = tokenSchema.safeParse(await answer.json()).data?.access_token;
      if (token === undefined) {
        throw new SignInRefused('GitHub did not accept the sign-in');
      }
      const [user, emails] = await Promise.all([read('/user', userSchema, token), read('/user/emails', emailsSchema, token)]);
      const email = emails.find(({ primary, verified }) => primary && verified);
      if (!email) {
        throw new SignInRefused('Your GitHub account has no verified primary email address');
      }
      return { method: 'github', subject: String(user.id), email: email.email, emailVerified: true, name: user.name ?? user.login };
    },
  };
}
