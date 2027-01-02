import { HOME } from '@vinyasa/core';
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
  key: string;
  signIn(token: string): Promise<TestClient>;
  open(cookie: string, key: string): TestClient;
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
  const key = `asana:${world.workspace.gid}`;
  const clients: TestClient[] = [];
  const open = (cookie: string, workspaceKey: string) => {
    const client = new TestClient(url, cookie, workspaceKey);
    clients.push(client);
    return client;
  };
  return {
    key,
    open,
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
      return open((answer.headers.get('set-cookie') ?? '').split(';')[0] ?? '', key);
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
  readonly key: string;
  readonly #url: string;
  readonly #records = new Map<string, unknown>();
  #socket: WebSocket | undefined;
  #home: WebSocket | undefined;
  #homeCursor = 0;
  cursor = 0;

  constructor(url: string, cookie: string, key: string) {
    this.#url = url;
    this.cookie = cookie;
    this.key = key;
  }

  async join(projectIds: string[] = []): Promise<void> {
    this.#socket = await this.#connect(this.key);
    this.#home = await this.#connect(HOME);
    this.focus(projectIds);
  }

  focus(projectIds: string[]): void {
    this.#socket?.send(JSON.stringify({ projectIds }));
  }

  leave(): void {
    this.#socket?.terminate();
    this.#home?.terminate();
  }

  request(path: string, init: RequestInit = {}): Promise<Response> {
    return fetch(`${this.#url}${path}`, {
      redirect: 'manual',
      ...init,
      headers: { cookie: this.cookie, 'content-type': 'application/json', ...init.headers },
    });
  }

  async pull(): Promise<PullLine[]> {
    const lines = await this.#pull(`/api/w/${this.key}/pull`, this.cursor);
    this.cursor = lines.find((line) => 'cursor' in line)?.cursor ?? this.cursor;
    const homeLines = await this.#pull('/api/home/pull', this.#homeCursor);
    this.#homeCursor = homeLines.find((line) => 'cursor' in line)?.cursor ?? this.#homeCursor;
    return lines;
  }

  async run(command: Command, id: string = randomUUID()): Promise<CommandOutcome> {
    const answer = await this.request(`/api/w/${this.key}/commands`, {
      method: 'POST',
      body: JSON.stringify({ commands: [{ id, command }] }),
    });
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

  async #connect(key: string): Promise<WebSocket> {
    const address = `${this.#url.replace('http', 'ws')}/api/live?workspace=${encodeURIComponent(key)}`;
    const socket = new WebSocket(address, { headers: { cookie: this.cookie } });
    await new Promise((resolve, reject) => {
      socket.once('open', resolve);
      socket.once('error', reject);
    });
    return socket;
  }

  async #pull(path: string, cursor: number): Promise<PullLine[]> {
    const answer = await this.request(path, { method: 'POST', body: JSON.stringify({ cursor }) });
    if (!answer.ok) {
      return [];
    }
    const lines = (await answer.text())
      .split('\n')
      .filter((line) => line !== '')
      .map((line): PullLine => JSON.parse(line));
    lines.forEach((line) => this.#apply(line));
    return lines;
  }

  #apply(line: PullLine): void {
    if ('cursor' in line) {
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
