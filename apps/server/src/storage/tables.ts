import { RECORD_KINDS, WORKSPACE_ROLES } from '@vinyasa/core';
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
  openWorkspaces: table(
    'open_workspaces',
    ['person_id', 'provider', 'workspace_id'],
    z.object({ person_id: text, provider: text, workspace_id: text, user_id: text, opened_at: number }),
  ),
  sessions: table('sessions', ['token_hash'], z.object({ token_hash: text, person_id: text, expires_at: number })),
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
    'connected_agents',
    ['id'],
    z.object({
      id: text,
      person_id: text,
      workspaces: text,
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
  ownWorkspaces: table('own_workspaces', ['id'], z.object({ id: text, name: text, prefix: text, last_number: number, created_at: number })),
  ownMembers: table(
    'own_members',
    ['workspace_id', 'person_id'],
    z.object({ workspace_id: text, person_id: text, role: z.enum(WORKSPACE_ROLES), joined_at: number }),
  ),
  ownInvitations: table(
    'own_invitations',
    ['token_hash'],
    z.object({
      token_hash: text,
      id: text,
      workspace_id: text,
      email: text,
      role: z.enum(WORKSPACE_ROLES),
      invited_by: text,
      expires_at: number,
    }),
  ),
  ownProjects: table('own_projects', ['id'], z.object({ id: text, workspace_id: text, revision: number, data: text })),
  ownLabels: table('own_labels', ['id'], z.object({ id: text, workspace_id: text, name: text, color: text })),
  ownTasks: table(
    'own_tasks',
    ['id'],
    z.object({
      id: text,
      workspace_id: text,
      number,
      revision: number,
      parent_id: text.nullable(),
      assignee_id: text.nullable(),
      is_loose: number,
      is_deleted: number,
      data: text,
    }),
  ),
  ownPlacements: table('own_placements', ['task_id', 'project_id'], z.object({ task_id: text, project_id: text, workspace_id: text })),
  ownBlockers: table('own_blockers', ['task_id', 'blocker_id'], z.object({ task_id: text, blocker_id: text, workspace_id: text })),
  ownActivities: table(
    'own_activities',
    ['id'],
    z.object({
      id: text,
      workspace_id: text,
      task_id: text,
      kind: z.enum(['comment', 'event']),
      author_id: text,
      author_name: text,
      created_at: number,
      body: text,
    }),
  ),
  ownFiles: table(
    'own_files',
    ['id'],
    z.object({ id: text, workspace_id: text, task_id: text, name: text, type: text, created_at: number }),
  ),
  ownNotifications: table(
    'own_notifications',
    ['id'],
    z.object({
      id: text,
      workspace_id: text,
      person_id: text,
      task_id: text,
      title: text,
      kind: z.enum(['comment', 'assigned', 'mention', 'completed']),
      summary: text,
      actor_id: text,
      created_at: number,
      is_read: number,
    }),
  ),
};

export type RowOf<T> = T extends Table<infer R> ? R : never;
