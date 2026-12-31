import type { Command, CommandOutcome, PullLine, RecordKind, RecordTypes } from '@vinyasa/core';
import { World, startFakeAsana } from '@vinyasa/fake-asana';
import type { FakeAsana } from '@vinyasa/fake-asana';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import { readConfig, startServer } from '../index.ts';
import type { RunningServer, SyncPace } from '../index.ts';
import { temporaryDatabase } from './temporary-database.ts';

const FAST_PACE: SyncPace = {
  focusedProjectMs: 50,
  webhookProjectMs: 60_000,
  otherProjectMs: 100,
  notificationsMs: 100,
  assignedMs: 200,
  projectListMs: 200,
  directoryMs: 500,
  signInCheckMs: 100,
  repositoriesMs: 200,
  pullRequestsMs: 100,
  checksMs: 100,
  reviewRequestsMs: 200,
};

const PATIENCE_MS = 8_000;

export interface Harness {
  asana: FakeAsana;
  world: World;
  server: RunningServer;
  url: string;
  signIn(token: string): Promise<TestClient>;
  close(): Promise<void>;
}

export async function startHarness(world: World, environment: Record<string, string> = {}, pace: Partial<SyncPace> = {}): Promise<Harness> {
  const asana = await startFakeAsana({ world, recordExchanges: true });
  const dataDirectory = mkdtempSync(join(tmpdir(), 'vinyasa-'));
  const temporary = process.env['TEST_DATABASE'] ? await temporaryDatabase(process.env['TEST_DATABASE']) : null;
  const database = temporary ? { DATABASE_URL: temporary.url, SECRET: 'test-secret' } : {};
  const config = readConfig({ PORT: '0', ASANA_URL: asana.url, DATA: dataDirectory, ...database, ...environment });
  const server = await startServer(config, { ...FAST_PACE, ...pace });
  const url = `http://127.0.0.1:${server.port}`;
  const clients: TestClient[] = [];
  return {
    asana,
    world,
    server,
    url,
    async signIn(token) {
      const answer = await fetch(`${url}/api/connect/asana/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      if (!answer.ok) {
        throw new Error(await answer.text());
      }
      const client = new TestClient(url, (answer.headers.get('set-cookie') ?? '').split(';')[0] ?? '');
      clients.push(client);
      return client;
    },
    async close() {
      clients.forEach((client) => client.leave());
      await server.close();
      await asana.close();
      await temporary?.drop();
      rmSync(dataDirectory, { recursive: true, force: true });
    },
  };
}

export class TestClient {
  readonly cookie: string;
  readonly #url: string;
  readonly #records = new Map<string, unknown>();
  #socket: WebSocket | undefined;
  cursor = 0;

  constructor(url: string, cookie: string) {
    this.#url = url;
    this.cookie = cookie;
  }

  async join(projectIds: string[] = []): Promise<void> {
    const socket = new WebSocket(`${this.#url.replace('http', 'ws')}/api/live`, { headers: { cookie: this.cookie } });
    this.#socket = socket;
    await new Promise((resolve, reject) => {
      socket.once('open', resolve);
      socket.once('error', reject);
    });
    this.focus(projectIds);
  }

  focus(projectIds: string[]): void {
    this.#socket?.send(JSON.stringify({ projectIds }));
  }

  leave(): void {
    this.#socket?.terminate();
  }

  request(path: string, init: RequestInit = {}): Promise<Response> {
    return fetch(`${this.#url}${path}`, {
      redirect: 'manual',
      ...init,
      headers: { cookie: this.cookie, 'content-type': 'application/json', ...init.headers },
    });
  }

  async pull(): Promise<PullLine[]> {
    const answer = await this.request('/api/pull', { method: 'POST', body: JSON.stringify({ cursor: this.cursor }) });
    const text = await answer.text();
    const lines = text
      .split('\n')
      .filter((line) => line !== '')
      .map((line): PullLine => JSON.parse(line));
    lines.forEach((line) => this.#apply(line));
    return lines;
  }

  async run(command: Command, id: string = randomUUID()): Promise<CommandOutcome> {
    const answer = await this.request('/api/commands', { method: 'POST', body: JSON.stringify({ commands: [{ id, command }] }) });
    const outcomes: CommandOutcome[] = JSON.parse(await answer.text());
    const [outcome] = outcomes;
    if (!outcome) {
      throw new Error('the server gave no outcome');
    }
    if (outcome.ok) {
      outcome.lines.forEach((line) => this.#apply(line));
    }
    return outcome;
  }

  read<Kind extends RecordKind>(kind: Kind, id: string): RecordTypes[Kind] | undefined {
    return this.all(kind).find((record) => record.id === id);
  }

  all<Kind extends RecordKind>(kind: Kind): RecordTypes[Kind][] {
    const records: RecordTypes[Kind][] = [];
    for (const [key, record] of this.#records) {
      if (key.startsWith(`${kind}/`)) {
        records.push(JSON.parse(JSON.stringify(record)));
      }
    }
    return records;
  }

  async until<T>(read: () => T | undefined | false | null, description: string): Promise<T> {
    const deadline = Date.now() + PATIENCE_MS;
    while (Date.now() < deadline) {
      await this.pull();
      const value = read();
      if (value !== undefined && value !== false && value !== null) {
        return value;
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error(`gave up waiting until ${description}`);
  }

  #apply(line: PullLine): void {
    if ('cursor' in line) {
      this.cursor = line.cursor;
      return;
    }
    const key = `${line.kind}/${line.id}`;
    if (line.data === null) {
      this.#records.delete(key);
    } else {
      this.#records.set(key, line.data);
    }
  }
}
