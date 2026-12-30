import { z } from 'zod';
import { ProviderError } from '../port.ts';
import type { ProviderFailure } from '../port.ts';
import type { Lane, RequestQueue } from './request-queue.ts';

const REQUEST_TIMEOUT_MS = 30_000;
const PAGE_SIZE = 100;
const MAX_ATTEMPTS = 6;
const DEFAULT_RETRY_SECONDS = 5;
const RETRY_BASE_MS = 400;

const errorBodySchema = z.object({ errors: z.array(z.object({ message: z.string() })) });

const pageSchema = z.object({
  data: z.array(z.unknown()),
  next_page: z.object({ offset: z.string() }).nullish(),
});

const objectSchema = z.object({ data: z.unknown() });

export type Query = Record<string, string>;

export type Payload = Record<string, unknown>;

export interface RawAnswer {
  status: number;
  json: unknown;
}

export interface AsanaRestOptions {
  apiUrl: string;
  queue: RequestQueue;
  accessToken: () => Promise<string>;
}

export class AsanaRest {
  readonly #options: AsanaRestOptions;
  readonly #lane: Lane;

  constructor(options: AsanaRestOptions, lane: Lane = 'interactive') {
    this.#options = options;
    this.#lane = lane;
  }

  onLane(lane: Lane): AsanaRest {
    return new AsanaRest(this.#options, lane);
  }

  async get<T extends z.ZodType>(path: string, fields: readonly string[], schema: T, query: Query = {}): Promise<z.output<T>> {
    const { json } = await this.#call('GET', pathOf(path, fields, query));
    return schema.parse(objectSchema.parse(json).data);
  }

  async raw(path: string, query: Query, acceptedStatus: number): Promise<RawAnswer> {
    return this.#call('GET', pathOf(path, [], query), undefined, acceptedStatus);
  }

  async list<T extends z.ZodType>(path: string, fields: readonly string[], schema: T, query: Query = {}): Promise<z.output<T>[]> {
    const items: z.output<T>[] = [];
    let offset: string | undefined;
    do {
      const pageQuery: Query = { ...query, limit: String(PAGE_SIZE), ...(offset === undefined ? {} : { offset }) };
      const { json } = await this.#call('GET', pathOf(path, fields, pageQuery));
      const page = pageSchema.parse(json);
      items.push(...page.data.map((entry) => schema.parse(entry)));
      offset = page.next_page?.offset;
    } while (offset !== undefined);
    return items;
  }

  async listOnce<T extends z.ZodType>(path: string, fields: readonly string[], schema: T, query: Query = {}): Promise<z.output<T>[]> {
    const { json } = await this.#call('GET', pathOf(path, fields, query));
    return pageSchema.parse(json).data.map((entry) => schema.parse(entry));
  }

  async put(path: string, data: Payload): Promise<void> {
    await this.#call('PUT', path, jsonBody(data));
  }

  async post(path: string, data: Payload): Promise<unknown> {
    const { json } = await this.#call('POST', path, jsonBody(data));
    return objectSchema.parse(json).data;
  }

  async postForm(path: string, form: FormData): Promise<void> {
    await this.#call('POST', path, { body: form, headers: {} });
  }

  async delete(path: string): Promise<void> {
    await this.#call('DELETE', path);
  }

  async #call(method: string, path: string, body?: RequestContent, acceptedStatus?: number): Promise<RawAnswer> {
    for (let attempt = 1; ; attempt += 1) {
      const answer = await this.#options.queue.run(this.#lane, () => this.#attempt(method, path, body));
      if (answer.kind === 'answer' && (answer.ok || answer.status === acceptedStatus)) {
        return answer;
      }
      if (attempt >= MAX_ATTEMPTS || !mayRetry(method, answer)) {
        throw errorOf(method, path, answer);
      }
      if (answer.kind === 'failed' || answer.status !== 429) {
        await delay(RETRY_BASE_MS * 2 ** (attempt - 1));
      }
    }
  }

  async #attempt(method: string, path: string, body: RequestContent | undefined): Promise<Attempt> {
    const token = await this.#options.accessToken();
    try {
      const response = await fetch(`${this.#options.apiUrl}${path}`, {
        method,
        headers: { accept: 'application/json', authorization: `Bearer ${token}`, ...body?.headers },
        ...(body === undefined ? {} : { body: body.body }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (response.status === 429) {
        const seconds = Number(response.headers.get('retry-after') ?? DEFAULT_RETRY_SECONDS);
        this.#options.queue.pauseFor((Number.isFinite(seconds) ? seconds : DEFAULT_RETRY_SECONDS) * 1000);
      }
      const text = await response.text();
      return { kind: 'answer', ok: response.ok, status: response.status, json: parseJson(text) };
    } catch (error) {
      return { kind: 'failed', message: error instanceof Error ? error.message : 'the request failed' };
    }
  }
}

interface RequestContent {
  body: string | FormData;
  headers: Record<string, string>;
}

type Attempt = { kind: 'answer'; ok: boolean; status: number; json: unknown } | { kind: 'failed'; message: string };

function jsonBody(data: Payload): RequestContent {
  return { body: JSON.stringify({ data }), headers: { 'content-type': 'application/json' } };
}

function pathOf(path: string, fields: readonly string[], query: Query): string {
  const parameters = new URLSearchParams({ ...query, ...(fields.length > 0 ? { opt_fields: fields.join(',') } : {}) }).toString();
  return parameters === '' ? path : `${path}?${parameters}`;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

function mayRetry(method: string, answer: Attempt): boolean {
  if (answer.kind === 'answer' && answer.status === 429) {
    return true;
  }
  return method === 'GET' && (answer.kind === 'failed' || answer.status >= 500);
}

function errorOf(method: string, path: string, answer: Attempt): ProviderError {
  const place = `${method} ${path.split('?')[0]}`;
  if (answer.kind === 'failed') {
    return new ProviderError('unavailable', `Asana did not answer ${place}: ${answer.message}`);
  }
  const details = errorBodySchema.safeParse(answer.json).data?.errors.map(({ message }) => message);
  return new ProviderError(failureOf(answer.status), details?.join('; ') || `Asana answered ${place} with HTTP ${answer.status}`);
}

function failureOf(status: number): ProviderFailure {
  if (status === 401) {
    return 'unauthorized';
  }
  if (status === 404 || status === 403) {
    return 'notFound';
  }
  return status === 429 || status >= 500 ? 'unavailable' : 'rejected';
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
