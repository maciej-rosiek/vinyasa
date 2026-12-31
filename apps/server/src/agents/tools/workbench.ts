import type { Command, Label, Project, Property, Status, Task, User } from '@vinyasa/core';
import { fieldsOf, statusOf, statusesOf } from '@vinyasa/lists';
import { randomUUID } from 'node:crypto';
import type { MemberRecords, Member, SyncEngine } from '../../sync/index.ts';
import type { AgentDirectory } from '../directory.ts';
import type { FoundAgent } from '../tokens.ts';

const MAX_SUGGESTIONS = 12;
const ID = /^\d{6,}$/;
const TASK_SEGMENTS: ReadonlySet<string> = new Set(['issue', 'task', 'subtask']);

export class ToolProblem extends Error {}

export interface WorkbenchOptions {
  member: Member;
  records: MemberRecords;
  engine: SyncEngine;
  agent: FoundAgent;
  directory: AgentDirectory;
  origin: string;
}

export class Workbench {
  readonly member: Member;
  readonly records: MemberRecords;
  readonly engine: SyncEngine;
  readonly origin: string;
  readonly #agent: FoundAgent;
  readonly #directory: AgentDirectory;

  constructor({ member, records, engine, agent, directory, origin }: WorkbenchOptions) {
    this.member = member;
    this.records = records;
    this.engine = engine;
    this.origin = origin;
    this.#agent = agent;
    this.#directory = directory;
  }

  async run(command: Command, action: string, task: Pick<Task, 'id' | 'title'>, object: string | null = null): Promise<string | null> {
    const [outcome] = await this.engine.run(this.member, [{ id: randomUUID(), command }]);
    const problem = outcome?.ok ? null : (outcome?.message ?? 'The change could not be saved');
    const createdId = outcome?.ok ? outcome.createdId : null;
    await this.#directory.record(this.#agent, {
      action,
      object,
      taskId: command.type === 'createTask' ? createdId : task.id,
      taskTitle: task.title,
      problem,
    });
    if (problem !== null) {
      throw new ToolProblem(problem);
    }
    return createdId;
  }

  async task(reference: string): Promise<Task> {
    const known = this.#knownTask(reference);
    if (known) {
      return known;
    }
    const id = taskIdOf(reference);
    if (id !== undefined) {
      await this.engine.openTask(this.member, id);
      await this.records.refresh();
    }
    const loaded = id === undefined ? undefined : this.records.get('task', id);
    if (!loaded) {
      throw new ToolProblem(`There is no issue "${reference}", or you have no access to it. Use the id or the key of the issue.`);
    }
    return loaded;
  }

  async tasks(references: readonly string[]): Promise<Task[]> {
    const tasks: Task[] = [];
    for (const reference of new Set(references)) {
      tasks.push(await this.task(reference));
    }
    return tasks.filter(({ id }, index) => tasks.findIndex((task) => task.id === id) === index);
  }

  async project(reference: string): Promise<Project> {
    const segments = segmentsOf(reference);
    const byId = segments.map((segment) => this.records.get('project', segment)).find((project) => project !== undefined);
    const project = byId ?? named(this.records.all('project'), reference, 'project');
    await this.engine.catchUpProject(this.member, project.id);
    await this.records.refresh();
    return this.records.get('project', project.id) ?? project;
  }

  user(reference: string): User {
    if (reference.toLowerCase() === 'me') {
      return this.records.get('user', this.member.userId) ?? { id: this.member.userId, name: 'me', email: null, photo: null };
    }
    const wanted = reference.replace(/^@/, '').toLowerCase();
    const users = this.records.all('user');
    return users.find(({ id, email }) => id === wanted || email?.toLowerCase() === wanted) ?? named(users, wanted, 'person');
  }

  label(reference: string): Label {
    return this.records.get('label', reference) ?? named(this.records.all('label'), reference, 'label');
  }

  status(projectId: string | null, reference: string): Status {
    const statuses = statusesOf(this.records, projectId);
    const wanted = reference.toLowerCase();
    return (
      statuses.find(({ id }) => id === reference) ?? statuses.find(({ kind }) => kind === wanted) ?? named(statuses, reference, 'status')
    );
  }

  field(task: Task, reference: string): Property {
    const fields = fieldsOf(this.records, task);
    return fields.find(({ id }) => id === reference) ?? named(fields, reference, 'field');
  }

  statusName(task: Task, projectId?: string): string {
    return statusOf(task, projectId).name;
  }

  isDescendant(task: Task, ancestorId: string): boolean {
    const visited = new Set<string>();
    for (let current: Task | undefined = task; current && !visited.has(current.id);) {
      if (current.id === ancestorId) {
        return true;
      }
      visited.add(current.id);
      current = current.parentId === null ? undefined : this.records.get('task', current.parentId);
    }
    return false;
  }

  #knownTask(reference: string): Task | undefined {
    const task = this.records.get('task', taskIdOf(reference) ?? reference.trim());
    if (task) {
      return task;
    }
    const wanted = reference.trim().toLowerCase();
    const matching = this.records.all('task').filter(({ key }) => key?.toLowerCase() === wanted);
    if (matching.length > 1) {
      throw new ToolProblem(`Several issues have the key "${reference}". Use one of these ids: ${matching.map(({ id }) => id).join(', ')}`);
    }
    return matching[0];
  }
}

export function named<T extends { id: string; name: string }>(items: T[], reference: string, what: string): T {
  const wanted = reference.trim().toLowerCase();
  const exact = items.filter(({ name }) => name.trim().toLowerCase() === wanted);
  const found = exact.length > 0 ? exact : items.filter(({ name }) => name.toLowerCase().includes(wanted));
  const [first] = found;
  if (first && found.length === 1) {
    return first;
  }
  const choices = (first ? found : items).slice(0, MAX_SUGGESTIONS).map(({ id, name }) => `"${name}" (${id})`);
  const list = choices.length === 0 ? '' : ` ${first ? 'Use the id of one of these' : 'There are, for example'}: ${choices.join(', ')}`;
  throw new ToolProblem(first ? `Several match the ${what} "${reference}".${list}` : `There is no ${what} "${reference}".${list}`);
}

function taskIdOf(reference: string): string | undefined {
  const segments = segmentsOf(reference);
  const marker = segments.findLastIndex((segment) => TASK_SEGMENTS.has(segment));
  return marker === -1 ? segments.findLast((segment) => ID.test(segment)) : segments[marker + 1];
}

function segmentsOf(reference: string): string[] {
  const trimmed = reference.trim();
  return URL.canParse(trimmed) ? new URL(trimmed).pathname.split('/').filter((segment) => segment !== '') : [trimmed];
}
