import type { Agent, AgentLogEntry, Person } from '@vinyasa/core';
import { randomUUID } from 'node:crypto';
import { findOne, tables } from '../storage/index.ts';
import type { Database } from '../storage/index.ts';
import { workspacesIn } from './tokens.ts';
import type { FoundAgent } from './tokens.ts';

const LOG_SIZE = 200;
const LOG_DAYS = 365;
const DAY_MS = 86_400_000;
const USE_PRECISION_MS = 60_000;
const UNKNOWN_PERSON: Person = { email: '', name: '' };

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
    const agents = await this.#database.find(
      tables.agents,
      { expires_at: { above: Date.now() }, ...(ofEverybody ? {} : { person_id: personId }) },
      { orderBy: 'created_at', descending: true },
    );
    const people = await this.#people(agents);
    return agents.map((agent) => {
      const isOwn = agent.person_id === personId;
      return {
        id: agent.id,
        kind: agent.kind,
        name: agent.name,
        access: agent.access,
        person: people.get(agent.person_id) ?? UNKNOWN_PERSON,
        workspaces: isOwn ? workspacesIn(agent) : [],
        isOwn,
        createdAt: agent.created_at,
        usedAt: agent.used_at,
        expiresAt: agent.expires_at,
      };
    });
  }

  async ownerOf(agentId: string): Promise<string | null> {
    return (await findOne(this.#database, tables.agents, { id: agentId }))?.person_id ?? null;
  }

  async markUsed(agentId: string): Promise<void> {
    const use = { used_at: Date.now() };
    const wasUsedBefore = await this.#database.update(
      tables.agents,
      { id: agentId, used_at: { below: Date.now() - USE_PRECISION_MS } },
      use,
    );
    if (wasUsedBefore === 0) {
      await this.#database.update(tables.agents, { id: agentId, used_at: null }, use);
    }
  }

  async record({ id, name, personId }: FoundAgent, { action, object, taskId, taskTitle, problem }: LoggedAction): Promise<void> {
    await this.#database.insert(tables.agentLog, {
      id: randomUUID(),
      person_id: personId,
      agent_id: id,
      agent_name: name,
      at: Date.now(),
      action,
      object,
      task_id: taskId,
      task_title: taskTitle,
      problem,
    });
  }

  async log(personId: string, ofEverybody: boolean): Promise<AgentLogEntry[]> {
    await this.#database.remove(tables.agentLog, { at: { below: Date.now() - LOG_DAYS * DAY_MS } });
    const entries = await this.#database.find(tables.agentLog, ofEverybody ? {} : { person_id: personId }, {
      orderBy: 'at',
      descending: true,
      limit: LOG_SIZE,
    });
    const people = await this.#people(entries);
    return entries.map(({ id, person_id, at, agent_name, action, object, task_id, task_title, problem }) => {
      const isOwn = person_id === personId;
      return {
        id,
        at,
        agentName: agent_name,
        personName: (people.get(person_id) ?? UNKNOWN_PERSON).name,
        isOwn,
        action: object === null ? action : `${action} ${isOwn ? object : '…'}`,
        taskId: task_id,
        taskTitle: isOwn ? task_title : null,
        problem: isOwn || problem === null ? problem : 'It did not work',
      };
    });
  }

  async #people(rows: { person_id: string }[]): Promise<ReadonlyMap<string, Person>> {
    const people = await this.#database.find(tables.people, { id: { in: [...new Set(rows.map(({ person_id }) => person_id))] } });
    return new Map(people.map(({ id, email, name }) => [id, { email, name }]));
  }
}
