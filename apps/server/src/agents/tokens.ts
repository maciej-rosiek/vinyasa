import { hashOfToken, newToken } from '../auth/index.ts';
import { readRow, write } from '../storage/index.ts';
import type { Database, Queries } from '../storage/index.ts';
import type { AgentAccess } from '@vinyasa/core';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';

export const ACCESS_TOKEN_SECONDS = 3_600;
const CODE_MS = 60_000;
const REFRESH_TOKEN_MS = 30 * 86_400_000;
const REUSE_GRACE_MS = 30_000;
const DAY_MS = 86_400_000;

const PREFIX = { code: 'vinyasa_code_', access: 'vinyasa_at_', refresh: 'vinyasa_rt_', personal: 'vinyasa_pat_' } as const;

type TokenKind = keyof typeof PREFIX;

const grantSchema = z.object({ redirectUrl: z.string(), codeChallenge: z.string() });
const storedTokenRow = z.object({
  agent_id: z.string(),
  app_id: z.string().nullable(),
  grant_data: z.string().nullable(),
  access: z.enum(['read', 'write']),
  expires_at: z.number(),
  used_at: z.number().nullable(),
});

export type CodeGrant = z.infer<typeof grantSchema>;

export interface AgentOwner {
  personId: string;
  providerId: string;
  userId: string;
  workspaceId: string;
}

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  access: AgentAccess;
}

export interface FoundAgent extends AgentOwner {
  id: string;
  name: string;
  kind: 'app' | 'token';
  appId: string | null;
  access: AgentAccess;
  tokenExpiresAt: number;
}

const foundAgentRow = z
  .object({
    id: z.string(),
    name: z.string(),
    kind: z.enum(['app', 'token']),
    app_id: z.string().nullable(),
    access: z.enum(['read', 'write']),
    person_id: z.string(),
    provider: z.string(),
    user_id: z.string(),
    workspace_id: z.string(),
    token_expires_at: z.number(),
  })
  .transform(({ id, name, kind, app_id, access, person_id, provider, user_id, workspace_id, token_expires_at }): FoundAgent => ({
    id,
    name,
    kind,
    appId: app_id,
    access,
    personId: person_id,
    providerId: provider,
    userId: user_id,
    workspaceId: workspace_id,
    tokenExpiresAt: token_expires_at,
  }));

export class AgentTokens {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  async startApp(owner: AgentOwner, app: { id: string; name: string }, access: AgentAccess, grant: CodeGrant): Promise<string> {
    const agentId = await this.#createAgent(owner, { kind: 'app', appId: app.id, name: app.name, access, expiresAt: Date.now() + CODE_MS });
    return issue(this.#database, agentId, 'code', Date.now() + CODE_MS, JSON.stringify(grant));
  }

  async createPersonal(owner: AgentOwner, name: string, access: AgentAccess, days: number): Promise<string> {
    const expiresAt = Date.now() + days * DAY_MS;
    const agentId = await this.#createAgent(owner, { kind: 'token', appId: null, name, access, expiresAt });
    return issue(this.#database, agentId, 'personal', expiresAt);
  }

  async redeemCode(code: string, appId: string, isExpected: (grant: CodeGrant) => boolean): Promise<IssuedTokens | null> {
    return this.#database.transaction(async (queries) => {
      const stored = await findToken(queries, code, 'code');
      if (!stored || stored.app_id !== appId || stored.grant_data === null) {
        return null;
      }
      if (!(await markUsed(queries, code))) {
        await endAgent(queries, stored.agent_id);
        return null;
      }
      const isValid = stored.expires_at > Date.now() && isExpected(grantSchema.parse(JSON.parse(stored.grant_data)));
      return isValid ? issuePair(queries, stored.agent_id, stored.access) : null;
    });
  }

  async refresh(refreshToken: string, appId: string): Promise<IssuedTokens | null> {
    return this.#database.transaction(async (queries) => {
      const stored = await findToken(queries, refreshToken, 'refresh');
      if (!stored || stored.app_id !== appId || stored.expires_at <= Date.now()) {
        return null;
      }
      const isFirstUse = await markUsed(queries, refreshToken);
      const usedAt = isFirstUse ? null : ((await findToken(queries, refreshToken, 'refresh'))?.used_at ?? null);
      const isRepeatedRequest = usedAt !== null && Date.now() - usedAt < REUSE_GRACE_MS;
      if (!isFirstUse && !isRepeatedRequest) {
        await endAgent(queries, stored.agent_id);
        return null;
      }
      return issuePair(queries, stored.agent_id, stored.access);
    });
  }

  async revoke(token: string, appId: string): Promise<void> {
    await this.#database.transaction(async (queries) => {
      const refresh = await findToken(queries, token, 'refresh');
      if (refresh?.app_id === appId) {
        await endAgent(queries, refresh.agent_id);
        return;
      }
      const access = await findToken(queries, token, 'access');
      if (access?.app_id === appId) {
        await write(queries, 'DELETE FROM agent_tokens WHERE token_hash = ?', hashOfToken(token));
      }
    });
  }

  async find(token: string): Promise<FoundAgent | null> {
    const sql = `SELECT a.id, a.name, a.kind, a.app_id, a.access, a.person_id, a.provider, a.user_id, a.workspace_id, t.expires_at AS token_expires_at
      FROM agent_tokens t JOIN agents a ON a.id = t.agent_id
      WHERE t.token_hash = ? AND t.kind IN ('access', 'personal') AND t.expires_at > ? AND a.expires_at > ?`;
    return (await readRow(this.#database, foundAgentRow, sql, hashOfToken(token), Date.now(), Date.now())) ?? null;
  }

  async end(agentId: string): Promise<void> {
    await this.#database.transaction((queries) => endAgent(queries, agentId));
  }

  async #createAgent(
    { personId, providerId, userId, workspaceId }: AgentOwner,
    { kind, appId, name, access, expiresAt }: { kind: string; appId: string | null; name: string; access: AgentAccess; expiresAt: number },
  ): Promise<string> {
    const id = randomUUID();
    await write(this.#database, 'DELETE FROM agent_tokens WHERE expires_at < ?', Date.now());
    await write(this.#database, 'DELETE FROM agents WHERE expires_at < ?', Date.now());
    await write(
      this.#database,
      `INSERT INTO agents (id, person_id, provider, user_id, workspace_id, kind, app_id, name, access, created_at, used_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
      id,
      personId,
      providerId,
      userId,
      workspaceId,
      kind,
      appId,
      name,
      access,
      Date.now(),
      expiresAt,
    );
    return id;
  }
}

async function issue(queries: Queries, agentId: string, kind: TokenKind, expiresAt: number, grant: string | null = null): Promise<string> {
  const token = `${PREFIX[kind]}${newToken()}`;
  await write(
    queries,
    'INSERT INTO agent_tokens (token_hash, agent_id, kind, grant_data, expires_at, used_at) VALUES (?, ?, ?, ?, ?, NULL)',
    hashOfToken(token),
    agentId,
    kind,
    grant,
    expiresAt,
  );
  return token;
}

async function issuePair(queries: Queries, agentId: string, access: AgentAccess): Promise<IssuedTokens> {
  const refreshExpiresAt = Date.now() + REFRESH_TOKEN_MS;
  await write(queries, 'UPDATE agents SET expires_at = ? WHERE id = ?', refreshExpiresAt, agentId);
  return {
    accessToken: await issue(queries, agentId, 'access', Date.now() + ACCESS_TOKEN_SECONDS * 1_000),
    refreshToken: await issue(queries, agentId, 'refresh', refreshExpiresAt),
    access,
  };
}

function findToken(queries: Queries, token: string, kind: TokenKind): Promise<z.infer<typeof storedTokenRow> | undefined> {
  const sql = `SELECT t.agent_id, a.app_id, t.grant_data, a.access, t.expires_at, t.used_at
    FROM agent_tokens t JOIN agents a ON a.id = t.agent_id WHERE t.token_hash = ? AND t.kind = ?`;
  return readRow(queries, storedTokenRow, sql, hashOfToken(token), kind);
}

async function markUsed(queries: Queries, token: string): Promise<boolean> {
  const sql = 'UPDATE agent_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL';
  return (await write(queries, sql, Date.now(), hashOfToken(token))) === 1;
}

async function endAgent(queries: Queries, agentId: string): Promise<void> {
  await write(queries, 'DELETE FROM agent_tokens WHERE agent_id = ?', agentId);
  await write(queries, 'DELETE FROM agents WHERE id = ?', agentId);
}
