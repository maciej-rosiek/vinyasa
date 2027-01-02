import { Client, StreamableHTTPClientTransport, UnauthorizedError } from '@modelcontextprotocol/client';
import type {
  OAuthClientProvider,
  OAuthDiscoveryState,
  StoredOAuthClientInformation,
  StoredOAuthTokens,
} from '@modelcontextprotocol/client';
import type { AgentAccess, SessionAnswer } from '@vinyasa/core';
import { z } from 'zod';
import type { Browser } from './browser.ts';

const RETURN_URL = 'http://127.0.0.1:7777/callback';

export class TestAgent {
  readonly client = new Client({ name: 'test-agent', version: '1.0.0' });
  readonly #url: URL;
  tokens: StoredOAuthTokens | undefined;
  app: StoredOAuthClientInformation | undefined;

  constructor(origin: string) {
    this.#url = new URL(`${origin}/mcp`);
  }

  async connectWithToken(token: string): Promise<void> {
    await this.client.connect(
      new StreamableHTTPClientTransport(this.#url, { requestInit: { headers: { authorization: `Bearer ${token}` } } }),
    );
  }

  async connect(browser: Browser, access: AgentAccess, documentUrl?: string): Promise<void> {
    let verifier = '';
    let answer: URLSearchParams | undefined;
    let discovered: OAuthDiscoveryState | undefined;
    this.app = documentUrl === undefined ? undefined : { client_id: documentUrl };
    const authProvider: OAuthClientProvider = {
      redirectUrl: RETURN_URL,
      clientMetadata: { client_name: 'Test agent', redirect_uris: [RETURN_URL], token_endpoint_auth_method: 'none' },
      state: () => 'state-1',
      clientInformation: () => this.app,
      saveClientInformation: (app) => {
        this.app = app;
      },
      tokens: () => this.tokens,
      saveTokens: (tokens) => {
        this.tokens = tokens;
      },
      saveCodeVerifier: (created) => {
        verifier = created;
      },
      codeVerifier: () => verifier,
      saveDiscoveryState: (state) => {
        discovered = state;
      },
      discoveryState: () => discovered,
      redirectToAuthorization: async (url) => {
        answer = await approve(browser, url, access);
      },
    };
    const transport = new StreamableHTTPClientTransport(this.#url, { authProvider });
    try {
      await this.client.connect(transport);
    } catch (error) {
      if (!(error instanceof UnauthorizedError) || !answer) {
        throw error;
      }
      await transport.finishAuth(answer);
      await this.client.connect(new StreamableHTTPClientTransport(this.#url, { authProvider }));
    }
  }

  async toolNames(): Promise<string[]> {
    return (await this.client.listTools()).tools.map(({ name }) => name);
  }

  async call<T extends z.ZodType>(name: string, input: Record<string, unknown>, schema: T): Promise<z.output<T>> {
    const { content, isError } = await this.client.callTool({ name, arguments: input });
    const text = content.map((block) => (block.type === 'text' ? block.text : '')).join('');
    if (isError) {
      throw new Error(text);
    }
    return schema.parse(JSON.parse(text));
  }
}

async function approve(browser: Browser, url: URL, access: AgentAccess): Promise<URLSearchParams> {
  await browser.open(url.href);
  return (await approveRequest(browser, url.origin, access)).searchParams;
}

export async function approveRequest(browser: Browser, origin: string, access: AgentAccess): Promise<URL> {
  const request = await browser.open(`${origin}/api/agents/request`);
  const { id: requestId } = z.object({ id: z.string() }).parse(await request.json());
  const answer = await browser.post(`${origin}/api/agents/request/approve`, {
    requestId,
    access,
    workspaces: await openWorkspaceKeys(browser, origin),
  });
  if (!answer.ok) {
    throw new Error(await answer.text());
  }
  return new URL(z.object({ url: z.string() }).parse(await answer.json()).url);
}

export async function openWorkspaceKeys(browser: Browser, origin: string): Promise<string[]> {
  const answer: SessionAnswer = JSON.parse(await (await browser.open(`${origin}/api/session`)).text());
  return answer.state === 'connected' ? answer.session.workspaces.map(({ key }) => key) : [];
}
