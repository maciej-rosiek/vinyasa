import { agentAccessSchema } from '@vinyasa/core';
import type { AgentAccess } from '@vinyasa/core';
import { z } from 'zod';
import { hashOfToken, newToken } from '../auth/index.ts';
import { readRow, write } from '../storage/index.ts';
import type { Database } from '../storage/index.ts';

export const REQUEST_SECONDS = 900;

const requestSchema = z.object({
  appId: z.string(),
  appName: z.string(),
  appHost: z.string().nullable(),
  redirectUrl: z.string(),
  codeChallenge: z.string(),
  state: z.string().nullable(),
  access: agentAccessSchema,
});
const requestRow = z.object({ data: z.string() });

export type PendingRequest = z.infer<typeof requestSchema>;

export class AgentRequests {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  async start(request: PendingRequest): Promise<string> {
    const id = newToken();
    await write(this.#database, 'DELETE FROM agent_requests WHERE expires_at < ?', Date.now());
    const sql = 'INSERT INTO agent_requests (id_hash, data, expires_at) VALUES (?, ?, ?)';
    await write(this.#database, sql, hashOfToken(id), JSON.stringify(request), Date.now() + REQUEST_SECONDS * 1_000);
    return id;
  }

  async find(id: string): Promise<PendingRequest | null> {
    const sql = 'SELECT data FROM agent_requests WHERE id_hash = ? AND expires_at > ?';
    const row = await readRow(this.#database, requestRow, sql, hashOfToken(id), Date.now());
    return row ? requestSchema.parse(JSON.parse(row.data)) : null;
  }

  async finish(id: string): Promise<boolean> {
    return (await write(this.#database, 'DELETE FROM agent_requests WHERE id_hash = ?', hashOfToken(id))) === 1;
  }
}

export function smallerAccess(wanted: AgentAccess, limit: AgentAccess): AgentAccess {
  return limit === 'read' ? 'read' : wanted;
}
