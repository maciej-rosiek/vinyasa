import { RECORD_KINDS } from '@vinyasa/core';
import { z } from 'zod';

export type Value = string | number | null;
export type Row = Record<string, Value>;

export interface Table<R extends Row> {
  name: string;
  key: readonly (keyof R & string)[];
  row: z.ZodType<R>;
}

function table<R extends Row>(name: string, key: readonly (keyof R & string)[], row: z.ZodType<R>): Table<R> {
  return { name, key, row };
}

const text = z.string();
const number = z.number();
const kind = z.enum(RECORD_KINDS);

export const tables = {
  accounts: table(
    'accounts',
    ['provider', 'user_id'],
    z.object({ provider: text, user_id: text, profile: text, credentials: text, active: number }),
  ),
  codeAccounts: table(
    'code_accounts',
    ['host', 'provider', 'user_id'],
    z.object({ host: text, provider: text, user_id: text, profile: text, credentials: text }),
  ),
  people: table('people', ['id'], z.object({ id: text, email: text, email_verified: number, name: text })),
  identities: table('identities', ['method', 'subject'], z.object({ method: text, subject: text, person_id: text })),
  connections: table(
    'connections',
    ['person_id', 'provider'],
    z.object({ person_id: text, provider: text, user_id: text, workspace_id: text }),
  ),
  sessions: table(
    'sessions',
    ['token_hash'],
    z.object({ token_hash: text, person_id: text, provider: text.nullable(), expires_at: number }),
  ),
  signIns: table(
    'sign_ins',
    ['person_id'],
    z.object({
      person_id: text,
      method: text,
      refresh_token: text.nullable(),
      signed_in_at: number,
      checked_at: number,
      active: number,
    }),
  ),
  agentApps: table('agent_apps', ['id'], z.object({ id: text, name: text, redirect_urls: text, used_at: number })),
  agentRequests: table('agent_requests', ['id_hash'], z.object({ id_hash: text, data: text, expires_at: number })),
  agents: table(
    'agents',
    ['id'],
    z.object({
      id: text,
      person_id: text,
      provider: text,
      user_id: text,
      workspace_id: text,
      kind: z.enum(['app', 'token']),
      app_id: text.nullable(),
      name: text,
      access: z.enum(['read', 'write']),
      created_at: number,
      used_at: number.nullable(),
      expires_at: number,
    }),
  ),
  agentTokens: table(
    'agent_tokens',
    ['token_hash'],
    z.object({
      token_hash: text,
      agent_id: text,
      kind: z.enum(['code', 'access', 'refresh', 'personal']),
      grant_data: text.nullable(),
      expires_at: number,
      used_at: number.nullable(),
    }),
  ),
  agentLog: table(
    'agent_log',
    ['id'],
    z.object({
      id: text,
      person_id: text,
      agent_id: text,
      agent_name: text,
      at: number,
      action: text,
      object: text.nullable(),
      task_id: text.nullable(),
      task_title: text.nullable(),
      problem: text.nullable(),
    }),
  ),
  emailLinks: table('email_links', ['token_hash'], z.object({ token_hash: text, email: text, created_at: number })),
  revisions: table('revisions', ['replica'], z.object({ replica: text, value: number })),
  records: table('records', ['replica', 'kind', 'id'], z.object({ replica: text, kind, id: text, revision: number, data: text })),
  entries: table(
    'entries',
    ['replica', 'scope', 'kind', 'id'],
    z.object({ replica: text, scope: text, kind, id: text, revision: number, active: number }),
  ),
  grants: table(
    'grants',
    ['replica', 'user_id', 'scope'],
    z.object({ replica: text, user_id: text, scope: text, revision: number, active: number }),
  ),
  projectSyncs: table(
    'project_syncs',
    ['replica', 'project_id'],
    z.object({
      replica: text,
      project_id: text,
      cursor: text,
      synced_by: text,
      webhook_key: text.nullable(),
      webhook_secret: text.nullable(),
    }),
  ),
  repositorySyncs: table('repository_syncs', ['replica', 'repository_id'], z.object({ replica: text, repository_id: text, cursor: text })),
  projectSettings: table(
    'project_settings',
    ['replica', 'project_id', 'key'],
    z.object({ replica: text, project_id: text, key: text, value: text }),
  ),
  commandOutcomes: table(
    'command_outcomes',
    ['replica', 'user_id', 'command_id'],
    z.object({
      replica: text,
      user_id: text,
      command_id: text,
      created_id: text.nullable(),
      temporary_id: text.nullable(),
      created_at: number,
    }),
  ),
};

export type RowOf<T> = T extends Table<infer R> ? R : never;
