import { hashOfToken, newToken } from '../auth/index.ts';
import { findOne, tables } from '../storage/index.ts';
import type { Database, Queries, RowOf } from '../storage/index.ts';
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

export type CodeGrant = z.infer<typeof grantSchema>;

const workspacesSchema = z.array(z.string());

export interface AgentOwner {
  personId: string;
  workspaces: string[];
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

interface StoredToken extends RowOf<typeof tables.agentTokens> {
  app_id: string | null;
  access: AgentAccess;
}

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
        await queries.remove(tables.agentTokens, { token_hash: hashOfToken(token) });
      }
    });
  }

  async find(token: string): Promise<FoundAgent | null> {
    const unexpired = { expires_at: { above: Date.now() } };
    const stored = await findOne(this.#database, tables.agentTokens, {
      token_hash: hashOfToken(token),
      kind: { in: ['access', 'personal'] },
      ...unexpired,
    });
    const agent = stored && (await findOne(this.#database, tables.agents, { id: stored.agent_id, ...unexpired }));
    return agent
      ? {
          id: agent.id,
          name: agent.name,
          kind: agent.kind,
          appId: agent.app_id,
          access: agent.access,
          personId: agent.person_id,
          workspaces: workspacesIn(agent),
          tokenExpiresAt: stored.expires_at,
        }
      : null;
  }

  async end(agentId: string): Promise<void> {
    await this.#database.transaction((queries) => endAgent(queries, agentId));
  }

  async #createAgent(
    { personId, workspaces }: AgentOwner,
    {
      kind,
      appId,
      name,
      access,
      expiresAt,
    }: { kind: 'app' | 'token'; appId: string | null; name: string; access: AgentAccess; expiresAt: number },
  ): Promise<string> {
    const id = randomUUID();
    await this.#database.remove(tables.agentTokens, { expires_at: { below: Date.now() } });
    await this.#database.remove(tables.agents, { expires_at: { below: Date.now() } });
    await this.#database.insert(tables.agents, {
      id,
      person_id: personId,
      workspaces: JSON.stringify(workspaces),
      kind,
      app_id: appId,
      name,
      access,
      created_at: Date.now(),
      used_at: null,
      expires_at: expiresAt,
    });
    return id;
  }
}

export function workspacesIn({ workspaces }: RowOf<typeof tables.agents>): string[] {
  return workspacesSchema.parse(JSON.parse(workspaces));
}

async function issue(queries: Queries, agentId: string, kind: TokenKind, expiresAt: number, grant: string | null = null): Promise<string> {
  const token = `${PREFIX[kind]}${newToken()}`;
  await queries.insert(tables.agentTokens, {
    token_hash: hashOfToken(token),
    agent_id: agentId,
    kind,
    grant_data: grant,
    expires_at: expiresAt,
    used_at: null,
  });
  return token;
}

async function issuePair(queries: Queries, agentId: string, access: AgentAccess): Promise<IssuedTokens> {
  const refreshExpiresAt = Date.now() + REFRESH_TOKEN_MS;
  await queries.update(tables.agents, { id: agentId }, { expires_at: refreshExpiresAt });
  return {
    accessToken: await issue(queries, agentId, 'access', Date.now() + ACCESS_TOKEN_SECONDS * 1_000),
    refreshToken: await issue(queries, agentId, 'refresh', refreshExpiresAt),
    access,
  };
}

async function findToken(queries: Queries, token: string, kind: TokenKind): Promise<StoredToken | null> {
  const stored = await findOne(queries, tables.agentTokens, { token_hash: hashOfToken(token), kind });
  const agent = stored && (await findOne(queries, tables.agents, { id: stored.agent_id }));
  return agent ? { ...stored, app_id: agent.app_id, access: agent.access } : null;
}

async function markUsed(queries: Queries, token: string): Promise<boolean> {
  return (await queries.update(tables.agentTokens, { token_hash: hashOfToken(token), used_at: null }, { used_at: Date.now() })) === 1;
}

async function endAgent(queries: Queries, agentId: string): Promise<void> {
  await queries.remove(tables.agentTokens, { agent_id: agentId });
  await queries.remove(tables.agents, { id: agentId });
}
