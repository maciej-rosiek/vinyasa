import { agentAccessSchema } from '@vinyasa/core';
import type { AgentAccess } from '@vinyasa/core';
import { z } from 'zod';
import { hashOfToken, newToken } from '../auth/index.ts';
import { findOne, tables } from '../storage/index.ts';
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

export type PendingRequest = z.infer<typeof requestSchema>;

export class AgentRequests {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  async start(request: PendingRequest): Promise<string> {
    const id = newToken();
    await this.#database.remove(tables.agentRequests, { expires_at: { below: Date.now() } });
    await this.#database.insert(tables.agentRequests, {
      id_hash: hashOfToken(id),
      data: JSON.stringify(request),
      expires_at: Date.now() + REQUEST_SECONDS * 1_000,
    });
    return id;
  }

  async find(id: string): Promise<PendingRequest | null> {
    const row = await findOne(this.#database, tables.agentRequests, { id_hash: hashOfToken(id), expires_at: { above: Date.now() } });
    return row ? requestSchema.parse(JSON.parse(row.data)) : null;
  }

  async finish(id: string): Promise<boolean> {
    return (await this.#database.remove(tables.agentRequests, { id_hash: hashOfToken(id) })) === 1;
  }
}

export function smallerAccess(wanted: AgentAccess, limit: AgentAccess): AgentAccess {
  return limit === 'read' ? 'read' : wanted;
}
