import type { Config } from '../config/index.ts';
import type { Database } from '../storage/index.ts';
import { mailSender } from '../mail/index.ts';
import { EmailLinks } from './email-links.ts';
import { gitHubMethod } from './github.ts';
import type { RedirectMethod } from './identity.ts';
import { openIdMethod } from './openid.ts';
import { People } from './people.ts';
import { Sessions } from './sessions.ts';

export { SignInRefused } from './identity.ts';
export type { Identity, PendingSignIn, RedirectMethod } from './identity.ts';
export { newToken } from './tokens.ts';

const GOOGLE_ISSUER = 'https://accounts.google.com';

export interface Auth {
  methods: ReadonlyMap<string, RedirectMethod>;
  emailLinks: EmailLinks | null;
  people: People;
  sessions: Sessions;
}

export function createAuth(config: Config, database: Database): Auth {
  const methods = [
    ...config.openId.map((openId) => openIdMethod(openId)),
    ...(config.google
      ? [openIdMethod({ ...config.google, key: 'google', label: 'Google', issuer: GOOGLE_ISSUER, trustEmail: false }, 'google')]
      : []),
    ...(config.github ? [gitHubMethod(config.github)] : []),
  ];
  return {
    methods: new Map(methods.map((method) => [method.info.id, method])),
    emailLinks: config.mail && new EmailLinks(database, mailSender(config.mail), config.origin),
    people: new People(database, config.signUpAllow),
    sessions: new Sessions(database, config.sessionDays),
  };
}
