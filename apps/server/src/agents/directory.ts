import type { Agent, AgentLogEntry } from '@vinyasa/core';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { readRow, readRows, write } from '../storage/index.ts';
import type { Database } from '../storage/index.ts';
import type { FoundAgent } from './tokens.ts';

const LOG_SIZE = 200;
const LOG_DAYS = 365;
const DAY_MS = 86_400_000;
const USE_PRECISION_MS = 60_000;

const agentRow = z.object({
  id: z.string(),
  kind: z.enum(['app', 'token']),
  name: z.string(),
  access: z.enum(['read', 'write']),
  person_id: z.string(),
  person_email: z.string(),
  person_name: z.string(),
  created_at: z.number(),
  used_at: z.number().nullable(),
  expires_at: z.number(),
});
const logRow = z.object({
  id: z.string(),
  person_id: z.string(),
  at: z.number(),
  agent_name: z.string(),
  person_name: z.string(),
  action: z.string(),
  object: z.string().nullable(),
  task_id: z.string().nullable(),
  task_title: z.string().nullable(),
  problem: z.string().nullable(),
});
const ownerRow = z.object({ person_id: z.string() });

export interface LoggedAction {
  action: string;
  object: string | null;
  taskId: string | null;
  taskTitle: string | null;
  problem: string | null;
}

export class AgentDirectory {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  async agents(personId: string, ofEverybody: boolean): Promise<Agent[]> {
    const rows = await readRows(
      this.#database,
      agentRow,
      `SELECT a.id, a.kind, a.name, a.access, a.person_id, p.email AS person_email, p.name AS person_name, a.created_at, a.used_at, a.expires_at
       FROM agents a JOIN people p ON p.id = a.person_id
       WHERE a.expires_at > ? AND (a.person_id = ? OR ? = 1) ORDER BY a.created_at DESC`,
      Date.now(),
      personId,
      ofEverybody ? 1 : 0,
    );
    return rows.map(({ id, kind, name, access, person_id, person_email, person_name, created_at, used_at, expires_at }) => ({
      id,
      kind,
      name,
      access,
      person: { email: person_email, name: person_name },
      isOwn: person_id === personId,
      createdAt: created_at,
      usedAt: used_at,
      expiresAt: expires_at,
    }));
  }

  async ownerOf(agentId: string): Promise<string | null> {
    return (await readRow(this.#database, ownerRow, 'SELECT person_id FROM agents WHERE id = ?', agentId))?.person_id ?? null;
  }

  async markUsed(agentId: string): Promise<void> {
    const sql = 'UPDATE agents SET used_at = ? WHERE id = ? AND (used_at IS NULL OR used_at < ?)';
    await write(this.#database, sql, Date.now(), agentId, Date.now() - USE_PRECISION_MS);
  }

  async record({ id, name, personId }: FoundAgent, { action, object, taskId, taskTitle, problem }: LoggedAction): Promise<void> {
    await write(
      this.#database,
      `INSERT INTO agent_log (id, person_id, agent_id, agent_name, at, action, object, task_id, task_title, problem) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      randomUUID(),
      personId,
      id,
      name,
      Date.now(),
      action,
      object,
      taskId,
      taskTitle,
      problem,
    );
  }

  async log(personId: string, ofEverybody: boolean): Promise<AgentLogEntry[]> {
    await write(this.#database, 'DELETE FROM agent_log WHERE at < ?', Date.now() - LOG_DAYS * DAY_MS);
    const rows = await readRows(
      this.#database,
      logRow,
      `SELECT l.id, l.person_id, l.at, l.agent_name, p.name AS person_name, l.action, l.object, l.task_id, l.task_title, l.problem
       FROM agent_log l JOIN people p ON p.id = l.person_id
       WHERE l.person_id = ? OR ? = 1 ORDER BY l.at DESC LIMIT ?`,
      personId,
      ofEverybody ? 1 : 0,
      LOG_SIZE,
    );
    return rows.map(({ id, person_id, at, agent_name, person_name, action, object, task_id, task_title, problem }) => {
      const isOwn = person_id === personId;
      return {
        id,
        at,
        agentName: agent_name,
        personName: person_name,
        isOwn,
        action: object === null ? action : `${action} ${isOwn ? object : '…'}`,
        taskId: task_id,
        taskTitle: isOwn ? task_title : null,
        problem: isOwn || problem === null ? problem : 'It did not work',
      };
    });
  }
}
