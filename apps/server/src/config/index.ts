import { join } from 'node:path';
import { z } from 'zod';

const optional = z
  .string()
  .optional()
  .transform((value) => (value === undefined || value === '' ? null : value));

const listWithDefault = (fallback: string) =>
  z
    .string()
    .default(fallback)
    .transform((value) =>
      value
        .split(',')
        .map((item) => item.trim())
        .filter((item) => item !== ''),
    );

const address = z.url().transform((value) => value.replace(/\/+$/, ''));

const flag = z
  .enum(['0', '1', ''])
  .optional()
  .transform((value) => (value === undefined || value === '' ? null : value === '1'));

export const AGENT_ACCESS_KINDS = ['oauth', 'tokens'] as const;

const environmentSchema = z.object({
  ADDRESS: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().default(4800),
  ORIGIN: address.default('http://localhost:4800'),
  DATA: z.string().default('data'),
  DATABASE_URL: optional,
  SECRET: optional,
  WEBHOOKS: flag,
  SIGNUP_ALLOW: listWithDefault('*'),
  SESSION_DAYS: z.coerce.number().positive().default(30),
  MAIL: optional,
  MAIL_FROM: optional,
  MAIL_URL: optional,
  MAIL_KEY: optional,
  GOOGLE_ID: optional,
  GOOGLE_SECRET: optional,
  GITHUB_ID: optional,
  GITHUB_SECRET: optional,
  GITHUB_URL: address.default('https://github.com'),
  GITHUB_APP_ID: optional,
  GITHUB_APP_SECRET: optional,
  GITHUB_APP_WEBHOOK_SECRET: optional,
  ASANA_URL: address.default('https://app.asana.com'),
  ASANA_ID: optional,
  ASANA_SECRET: optional,
  ASANA_SIGN_IN: flag,
  ASANA_TOKENS: flag,
  ASANA_WORKSPACES: listWithDefault(''),
  COMPLETED_HISTORY_DAYS: z.coerce.number().int().positive().default(90),
  DEMO_TOKEN: optional,
  OWN_WORKSPACES: flag,
  ADMINS: listWithDefault(''),
  AGENTS: listWithDefault('oauth').pipe(z.array(z.enum(AGENT_ACCESS_KINDS))),
  AGENT_APPS: listWithDefault('*'),
});

const openIdSchema = z.object({
  ISSUER: address,
  ID: z.string().min(1),
  SECRET: z.string().min(1),
  LABEL: optional,
  TRUST_EMAIL: flag,
  RECHECK: flag,
});

export interface ClientConfig {
  id: string;
  secret: string;
}

export interface OpenIdConfig extends ClientConfig {
  key: string;
  label: string;
  issuer: string;
  trustEmail: boolean;
  rechecks: boolean;
}

export interface MailConfig {
  service: string;
  from: string;
  url: string | null;
  key: string | null;
}

export interface Config {
  address: string;
  port: number;
  origin: string;
  dataDirectory: string;
  databaseUrl: string;
  secret: string | null;
  webhooks: boolean;
  signUpAllow: string[];
  sessionDays: number;
  mail: MailConfig | null;
  google: ClientConfig | null;
  github: (ClientConfig & { url: string }) | null;
  gitHubApp: (ClientConfig & { url: string; webhookSecret: string | null }) | null;
  openId: OpenIdConfig[];
  asana: { url: string; client: ClientConfig | null; signIn: boolean; tokens: boolean; workspaces: string[]; completedHistoryDays: number };
  ownWorkspaces: boolean;
  demoToken: string | null;
  admins: string[];
  agents: { oauth: boolean; tokens: boolean; apps: string[] };
}

type Environment = Record<string, string | undefined>;

export function readConfig(environment: Environment): Config {
  const values = environmentSchema.parse(environment);
  if (values.DATABASE_URL !== null && values.SECRET === null) {
    throw new Error('SECRET is missing, DATABASE_URL needs it to encrypt the tokens in the database');
  }
  const google = clientOf('GOOGLE', values.GOOGLE_ID, values.GOOGLE_SECRET);
  const asana = clientOf('ASANA', values.ASANA_ID, values.ASANA_SECRET);
  const github = clientOf('GITHUB', values.GITHUB_ID, values.GITHUB_SECRET);
  const gitHubApp = clientOf('GITHUB_APP', values.GITHUB_APP_ID, values.GITHUB_APP_SECRET);
  const openId = openIdOf(environment);
  const mail = mailOf(values);
  const hasOtherSignIn = google !== null || github !== null || openId.length > 0 || mail !== null;
  return {
    address: values.ADDRESS,
    port: values.PORT,
    origin: values.ORIGIN,
    dataDirectory: values.DATA,
    databaseUrl: values.DATABASE_URL ?? `sqlite:${join(values.DATA, 'vinyasa.db')}`,
    secret: values.SECRET,
    webhooks: values.WEBHOOKS ?? values.ORIGIN.startsWith('https:'),
    signUpAllow: values.SIGNUP_ALLOW.map((entry) => entry.toLowerCase()),
    sessionDays: values.SESSION_DAYS,
    mail,
    google,
    github: github && { ...github, url: values.GITHUB_URL },
    gitHubApp: gitHubApp && { ...gitHubApp, url: values.GITHUB_URL, webhookSecret: values.GITHUB_APP_WEBHOOK_SECRET },
    openId,
    asana: {
      url: values.ASANA_URL,
      client: asana,
      signIn: values.ASANA_SIGN_IN ?? !hasOtherSignIn,
      tokens: values.ASANA_TOKENS ?? (asana === null || values.DEMO_TOKEN !== null),
      workspaces: values.ASANA_WORKSPACES,
      completedHistoryDays: values.COMPLETED_HISTORY_DAYS,
    },
    ownWorkspaces: values.OWN_WORKSPACES ?? true,
    demoToken: values.DEMO_TOKEN,
    admins: values.ADMINS.map((entry) => entry.toLowerCase()),
    agents: {
      oauth: values.AGENTS.includes('oauth'),
      tokens: values.AGENTS.includes('tokens'),
      apps: values.AGENT_APPS.map((entry) => entry.toLowerCase()),
    },
  };
}

function clientOf(name: string, id: string | null, secret: string | null): ClientConfig | null {
  if (id === null && secret === null) {
    return null;
  }
  if (id === null || secret === null) {
    throw new Error(`${name}_ID and ${name}_SECRET belong together, one of them is missing`);
  }
  return { id, secret };
}

function openIdOf(environment: Environment): OpenIdConfig[] {
  const issuers = Object.entries(environment).filter(([, value]) => value !== undefined && value !== '');
  const names = issuers.flatMap(([variable]) => /^OPENID_([A-Z0-9]+)_ISSUER$/.exec(variable)?.[1] ?? []);
  return names.toSorted().map((name) => {
    const own = Object.entries(environment).flatMap(([variable, value]) => {
      const prefix = `OPENID_${name}_`;
      return variable.startsWith(prefix) ? [[variable.slice(prefix.length), value]] : [];
    });
    const settings = openIdSchema.parse(Object.fromEntries(own), {
      error: (issue) => `OPENID_${name}_${issue.path?.join('_') ?? ''} is not valid`,
    });
    return {
      key: name.toLowerCase(),
      label: settings.LABEL ?? name.charAt(0) + name.slice(1).toLowerCase(),
      issuer: settings.ISSUER,
      id: settings.ID,
      secret: settings.SECRET,
      trustEmail: settings.TRUST_EMAIL ?? false,
      rechecks: settings.RECHECK ?? false,
    };
  });
}

function mailOf(values: z.output<typeof environmentSchema>): MailConfig | null {
  const { MAIL: service, MAIL_FROM: from, MAIL_URL: url, MAIL_KEY: key } = values;
  if (service === null) {
    return null;
  }
  if (from === null) {
    throw new Error('MAIL_FROM is missing, sign-in links need a sender');
  }
  return { service, from, url, key };
}
