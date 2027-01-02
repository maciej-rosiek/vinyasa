import type { Command, Label, Project, Property, RecordLine, SearchResult, Status, Task, User } from '@vinyasa/core';
import { fieldsOf, statusOf, statusesOf } from '@vinyasa/lists';
import type { Records } from '@vinyasa/lists';
import { randomUUID } from 'node:crypto';
import { ProviderError } from '../../providers/port.ts';
import type { JoinedRecords, Member, SyncEngine } from '../../sync/index.ts';
import type { AgentDirectory } from '../directory.ts';
import type { FoundAgent } from '../tokens.ts';

const MAX_SUGGESTIONS = 12;
const ID = /^(?:\d{6,}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;
const TASK_SEGMENTS: ReadonlySet<string> = new Set(['issue', 'task', 'subtask']);

export class ToolProblem extends Error {}

export interface WorkbenchOptions {
  members: Member[];
  names: ReadonlyMap<string, string>;
  records: JoinedRecords;
  engine: SyncEngine;
  agent: FoundAgent;
  directory: AgentDirectory;
  origin: string;
}

export class Workbench {
  readonly members: readonly Member[];
  readonly records: JoinedRecords;
  readonly userIds: ReadonlySet<string>;
  readonly origin: string;
  readonly #engine: SyncEngine;
  readonly #names: ReadonlyMap<string, string>;
  readonly #agent: FoundAgent;
  readonly #directory: AgentDirectory;

  constructor({ members, names, records, engine, agent, directory, origin }: WorkbenchOptions) {
    this.members = members;
    this.records = records;
    this.userIds = new Set(members.map(({ userId }) => userId));
    this.#engine = engine;
    this.#names = names;
    this.origin = origin;
    this.#agent = agent;
    this.#directory = directory;
  }

  async run(command: Command, action: string, task: Pick<Task, 'id' | 'title'>, object: string | null = null): Promise<string | null> {
    const [outcome] = await this.#engine.run(this.#memberFor(command), [{ id: randomUUID(), command }]);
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
      await this.openTask(id);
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
    await this.#engine.catchUpProject(this.#memberOf('project', project.id), project.id);
    await this.records.refresh();
    return this.records.get('project', project.id) ?? project;
  }

  async openTask(id: string): Promise<RecordLine[]> {
    const known = this.records.memberOf('task', id);
    for (const member of known ? [known] : this.members) {
      const lines = await this.#engine.openTask(member, id).catch((error: unknown) => {
        if (known || !(error instanceof ProviderError)) {
          throw error;
        }
        return [];
      });
      if (lines.some(({ data }) => data !== null)) {
        return lines;
      }
    }
    return [];
  }

  async loadSubIssues(parentIds: readonly string[]): Promise<void> {
    for (const [member, ids] of Map.groupBy(parentIds, (id) => this.#memberOf('task', id))) {
      await this.#engine.loadSubIssues(member, ids);
    }
  }

  async catchUpAssigned(): Promise<void> {
    await Promise.all(this.members.map((member) => this.#engine.catchUpAssigned(member)));
  }

  async search(query: string): Promise<SearchResult[]> {
    const found = await Promise.all(
      this.members.map(({ connection, workspaceId }) =>
        connection.search(workspaceId, query).catch((error: unknown) => {
          if (error instanceof ProviderError) {
            return [];
          }
          throw error;
        }),
      ),
    );
    return found.flat();
  }

  workspaceOf(projectId: string): Member {
    return this.#memberOf('project', projectId);
  }

  workspaceName({ replica }: Member): string | undefined {
    return this.members.length > 1 ? this.#names.get(replica.id) : undefined;
  }

  workspaceFor(projectId: string | null, parentId: string | null): Member {
    if (projectId !== null) {
      return this.#memberOf('project', projectId);
    }
    if (parentId !== null) {
      return this.#memberOf('task', parentId);
    }
    const [only] = this.members;
    if (!only || this.members.length > 1) {
      throw new ToolProblem('Say the project or the parent of the issue, because there are several workspaces');
    }
    return only;
  }

  workspaceOfTask(task: Task): Member {
    return this.#memberOf('task', task.id);
  }

  user(reference: string, member?: Member): User {
    if (reference.toLowerCase() === 'me') {
      const userId = (member ?? this.members[0])?.userId ?? '';
      return this.records.get('user', userId) ?? { id: userId, name: 'me', email: null, photo: null };
    }
    const wanted = reference.replace(/^@/, '').toLowerCase();
    const users = this.#recordsIn(member).all('user');
    return users.find(({ id, email }) => id === wanted || email?.toLowerCase() === wanted) ?? named(users, wanted, 'person');
  }

  label(reference: string, member?: Member): Label {
    const records = this.#recordsIn(member);
    return records.get('label', reference) ?? named(records.all('label'), reference, 'label');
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

  #recordsIn(member: Member | undefined): Records {
    return (member && this.records.of(member)) ?? this.records;
  }

  #memberFor(command: Command): Member {
    if (command.type === 'createTask') {
      return this.workspaceFor(command.projectId, command.parentId);
    }
    if (!('taskId' in command)) {
      throw new ToolProblem('This change is not possible here');
    }
    return this.#memberOf('task', command.taskId);
  }

  #memberOf(kind: 'task' | 'project', id: string): Member {
    const member = this.records.memberOf(kind, id) ?? (this.members.length === 1 ? this.members[0] : undefined);
    if (!member) {
      throw new ToolProblem(`The ${kind === 'task' ? 'issue' : 'project'} "${id}" is not in one of your workspaces`);
    }
    return member;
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
