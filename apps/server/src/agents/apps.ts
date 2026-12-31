import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { readRow, write } from '../storage/index.ts';
import type { Database } from '../storage/index.ts';
import { fetchAppDocument, isDocumentUrl } from './app-document.ts';
import { hostOf, isRedirectUrl } from './redirect-urls.ts';

const DOCUMENT_LIFETIME_MS = 3_600_000;
const MAX_DOCUMENTS = 500;
const MAX_REGISTRATIONS = 5_000;
const EVICTED_REGISTRATIONS = 100;
const UNUSED_REGISTRATION_MS = 90 * 86_400_000;

const redirectUrlsSchema = z.array(z.string().max(2_000).refine(isRedirectUrl)).min(1).max(20);
const nameSchema = z.string().trim().min(1).max(100);
const documentSchema = z.object({ client_id: z.string(), client_name: nameSchema.optional(), redirect_uris: redirectUrlsSchema });
const appRow = z.object({ id: z.string(), name: z.string(), redirect_urls: z.string() });
const countRow = z.object({ count: z.number() });

export const registrationSchema = z.object({ client_name: nameSchema.optional(), redirect_uris: redirectUrlsSchema });

export interface AgentApp {
  id: string;
  name: string;
  host: string | null;
  redirectUrls: string[];
}

export class AgentAppRefused extends Error {}

export class AgentApps {
  readonly #database: Database;
  readonly #allowed: string[];
  readonly #acceptsLocal: boolean;
  readonly #documents = new Map<string, { app: AgentApp; readAt: number }>();

  constructor(database: Database, allowed: string[], acceptsLocal: boolean) {
    this.#database = database;
    this.#allowed = allowed;
    this.#acceptsLocal = acceptsLocal;
  }

  async find(id: string): Promise<AgentApp> {
    const app = isDocumentUrl(id, this.#acceptsLocal) ? await this.#published(id) : await this.#registered(id);
    if (!this.#isAllowed(app)) {
      throw new AgentAppRefused(`${app.name} may not connect to this server`);
    }
    return app;
  }

  async isStillAllowed(id: string): Promise<boolean> {
    if (this.#allowed.includes('*')) {
      return true;
    }
    if (isDocumentUrl(id, this.#acceptsLocal)) {
      return this.#mayPublish(new URL(id).hostname);
    }
    try {
      return this.#isAllowed(await this.#registered(id));
    } catch (error) {
      if (error instanceof AgentAppRefused) {
        return false;
      }
      throw error;
    }
  }

  async register({ client_name, redirect_uris }: z.output<typeof registrationSchema>): Promise<AgentApp> {
    const [first = ''] = redirect_uris;
    const app = { id: randomUUID(), name: client_name ?? hostOf(first), host: null, redirectUrls: redirect_uris };
    if (!this.#isAllowed(app)) {
      throw new AgentAppRefused(`${app.name} may not connect to this server`);
    }
    await write(
      this.#database,
      `DELETE FROM agent_apps WHERE used_at < ? AND NOT EXISTS (SELECT 1 FROM agents WHERE agents.app_id = agent_apps.id)`,
      Date.now() - UNUSED_REGISTRATION_MS,
    );
    const known = await readRow(this.#database, countRow, 'SELECT count(*) AS count FROM agent_apps');
    if ((known?.count ?? 0) >= MAX_REGISTRATIONS) {
      await write(
        this.#database,
        `DELETE FROM agent_apps WHERE id IN (
           SELECT id FROM agent_apps WHERE NOT EXISTS (SELECT 1 FROM agents WHERE agents.app_id = agent_apps.id) ORDER BY used_at LIMIT ?)`,
        EVICTED_REGISTRATIONS,
      );
    }
    const sql = 'INSERT INTO agent_apps (id, name, redirect_urls, used_at) VALUES (?, ?, ?, ?)';
    await write(this.#database, sql, app.id, app.name, JSON.stringify(app.redirectUrls), Date.now());
    return app;
  }

  async #registered(id: string): Promise<AgentApp> {
    const row = await readRow(this.#database, appRow, 'SELECT id, name, redirect_urls FROM agent_apps WHERE id = ?', id);
    if (!row) {
      throw new AgentAppRefused('This server does not know the app. Remove the connection in the app and add it again');
    }
    await write(this.#database, 'UPDATE agent_apps SET used_at = ? WHERE id = ?', Date.now(), id);
    return { id, name: row.name, host: null, redirectUrls: redirectUrlsSchema.parse(JSON.parse(row.redirect_urls)) };
  }

  async #published(id: string): Promise<AgentApp> {
    const known = this.#documents.get(id);
    if (known && known.readAt > Date.now() - DOCUMENT_LIFETIME_MS) {
      return known.app;
    }
    const app = await this.#read(id);
    if (this.#documents.size >= MAX_DOCUMENTS) {
      this.#documents.clear();
    }
    this.#documents.set(id, { app, readAt: Date.now() });
    return app;
  }

  async #read(id: string): Promise<AgentApp> {
    const { hostname } = new URL(id);
    if (!this.#mayPublish(hostname)) {
      throw new AgentAppRefused(`Apps of ${hostname} may not connect to this server`);
    }
    let document: z.output<typeof documentSchema>;
    try {
      document = documentSchema.parse(await fetchAppDocument(id, this.#acceptsLocal));
    } catch (error) {
      console.warn(`the description of the app ${id} could not be read`, error);
      throw new AgentAppRefused(`The description of the app at ${hostname} could not be read`);
    }
    if (document.client_id !== id) {
      throw new AgentAppRefused(`The description of the app at ${hostname} belongs to another app`);
    }
    return { id, name: document.client_name ?? hostname, host: hostname, redirectUrls: document.redirect_uris };
  }

  #mayPublish(host: string): boolean {
    return this.#allowed.includes('*') || this.#allowed.includes(host);
  }

  #isAllowed({ host, redirectUrls }: AgentApp): boolean {
    return host === null ? redirectUrls.map(hostOf).every((target) => this.#mayPublish(target)) : this.#mayPublish(host);
  }
}
