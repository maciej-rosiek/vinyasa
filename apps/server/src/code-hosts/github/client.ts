import { z } from 'zod';
import type { ProviderFailure } from '../../providers/port.ts';
import { CodeHostError } from '../port.ts';

const REQUEST_TIMEOUT_MS = 30_000;
const DEFAULT_PAUSE_SECONDS = 60;
const PAGE_SIZE = 100;

const errorsSchema = z.array(z.object({ type: z.string().optional(), message: z.string() }));
const answerSchema = z.object({ data: z.unknown(), errors: errorsSchema.optional() });
const messageSchema = z.object({ message: z.string() });

export const PUBLIC_GITHUB = 'https://github.com';

export interface GitHubAddresses {
  rest: string;
  graphql: string;
}

export function addressesOf(url: string): GitHubAddresses {
  return url === PUBLIC_GITHUB
    ? { rest: 'https://api.github.com', graphql: 'https://api.github.com/graphql' }
    : { rest: `${url}/api/v3`, graphql: `${url}/api/graphql` };
}

export class GitHubClient {
  readonly #addresses: GitHubAddresses;
  readonly #accessToken: () => Promise<string>;
  #pausedUntil = 0;

  constructor(addresses: GitHubAddresses, accessToken: () => Promise<string>) {
    this.#addresses = addresses;
    this.#accessToken = accessToken;
  }

  async query<T extends z.ZodType>(query: string, variables: Record<string, unknown>, schema: T): Promise<z.output<T>> {
    const { data, errors } = await this.#ask(query, variables);
    const known = schema.safeParse(data);
    if (known.success) {
      return known.data;
    }
    const [error] = errors;
    throw error ? new CodeHostError(failureOfType(error.type), error.message) : known.error;
  }

  async mutate(mutation: string, input: Record<string, unknown>): Promise<void> {
    const { errors } = await this.#ask(mutation, { input });
    const [error] = errors;
    if (error) {
      throw new CodeHostError('rejected', error.message);
    }
  }

  async list<T>(path: string, schema: z.ZodType<T[]>, maxPages: number): Promise<T[]> {
    const items: T[] = [];
    for (let page = 1; page <= maxPages; page += 1) {
      const answer = await this.#send(`${this.#addresses.rest}${path}?per_page=${PAGE_SIZE}&page=${page}`, {});
      const found = schema.parse(await answer.json());
      items.push(...found);
      if (found.length < PAGE_SIZE) {
        break;
      }
    }
    return items;
  }

  async #ask(query: string, variables: Record<string, unknown>): Promise<{ data: unknown; errors: z.infer<typeof errorsSchema> }> {
    const answer = await this.#send(this.#addresses.graphql, { method: 'POST', body: JSON.stringify({ query, variables }) });
    const { data, errors = [] } = answerSchema.parse(await answer.json());
    const limit = errors.find(({ type }) => type === 'RATE_LIMITED' || type === 'RATE_LIMIT');
    if (limit) {
      this.#pause(answer);
      throw new CodeHostError('unavailable', limit.message);
    }
    return { data, errors };
  }

  async #send(url: string, init: RequestInit): Promise<Response> {
    if (this.#pausedUntil > Date.now()) {
      throw new CodeHostError('unavailable', 'GitHub allows no more requests for the moment');
    }
    const token = await this.#accessToken();
    const answer = await fetch(url, {
      ...init,
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        'user-agent': 'vinyasa',
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    }).catch((error: unknown) => {
      throw new CodeHostError('unavailable', `GitHub did not answer: ${error instanceof Error ? error.message : 'the request failed'}`);
    });
    if (answer.ok) {
      return answer;
    }
    const isLimited =
      answer.status === 429 ||
      (answer.status === 403 && (answer.headers.has('retry-after') || answer.headers.get('x-ratelimit-remaining') === '0'));
    if (isLimited) {
      this.#pause(answer);
    }
    const message = messageSchema.safeParse(await answer.json().catch(() => null)).data?.message;
    throw new CodeHostError(
      isLimited ? 'unavailable' : failureOfStatus(answer.status),
      message ?? `GitHub answered with HTTP ${answer.status}`,
    );
  }

  #pause({ headers }: Response): void {
    const resetsAt = Number(headers.get('x-ratelimit-reset')) * 1000;
    const seconds = Number(headers.get('retry-after') ?? DEFAULT_PAUSE_SECONDS);
    this.#pausedUntil = Math.max(resetsAt, Date.now() + seconds * 1000);
  }
}

function failureOfStatus(status: number): ProviderFailure {
  if (status === 401) {
    return 'unauthorized';
  }
  if (status === 403 || status === 404) {
    return 'notFound';
  }
  return status >= 500 ? 'unavailable' : 'rejected';
}

function failureOfType(type: string | undefined): ProviderFailure {
  return type === 'NOT_FOUND' || type === 'FORBIDDEN' ? 'notFound' : 'rejected';
}
