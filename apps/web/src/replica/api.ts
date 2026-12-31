import type {
  AgentApproval,
  AgentOverview,
  AgentRequest,
  NewAgentToken,
  CommandEnvelope,
  ChangedFiles,
  CommandOutcome,
  PullLine,
  PullRequest,
  PullRequestAction,
  PullRequestDetails,
  PullRequestOptions,
  RecordLine,
  SearchResult,
  SessionAnswer,
} from '@vinyasa/core';

export type PullRequestAddress = Pick<PullRequest, 'repository' | 'number'>;

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request(path: string, init: RequestInit = {}): Promise<Response> {
  const answer = await fetch(`/api${path}`, init);
  if (!answer.ok) {
    const body: { message?: string } = await answer.json().catch(() => ({}));
    throw new ApiError(answer.status, body.message ?? 'The server did not answer as expected');
  }
  return answer;
}

function post(path: string, body: unknown): Promise<Response> {
  return request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
}

export const api = {
  async session(): Promise<SessionAnswer> {
    return (await request('/session')).json();
  },

  async signOut(): Promise<void> {
    await request('/session', { method: 'DELETE' });
  },

  async switchWorkspace(workspaceId: string): Promise<void> {
    await post('/session/workspace', { workspaceId });
  },

  async sendSignInLink(email: string): Promise<void> {
    await post('/sign-in/email', { email });
  },

  async redeemSignInLink(token: string): Promise<{ path: string }> {
    return (await post('/sign-in/email/redeem', { token })).json();
  },

  async connectWithToken(providerId: string, token: string): Promise<void> {
    await post(`/connect/${providerId}/token`, { token });
  },

  async *pull(cursor: number): AsyncGenerator<PullLine[]> {
    const { body } = await post('/pull', { cursor });
    if (!body) {
      return;
    }
    let rest = '';
    for await (const text of textChunks(body)) {
      const lines = (rest + text).split('\n');
      rest = lines.pop() ?? '';
      if (lines.length > 0) {
        yield JSON.parse(`[${lines.join(',')}]`);
      }
    }
  },

  async run(commands: CommandEnvelope[]): Promise<CommandOutcome[]> {
    return (await post('/commands', { commands })).json();
  },

  async openTask(taskId: string): Promise<RecordLine[]> {
    return (await request(`/tasks/${taskId}/open`, { method: 'POST' })).json();
  },

  async loadSubIssues(taskIds: string[]): Promise<RecordLine[]> {
    return (await post('/tasks/sub-issues', { taskIds })).json();
  },

  async upload(taskId: string, file: File): Promise<RecordLine[]> {
    const form = new FormData();
    form.set('file', file);
    return (await request(`/tasks/${taskId}/attachments`, { method: 'POST', body: form })).json();
  },

  async agents(): Promise<AgentOverview> {
    return (await request('/agents')).json();
  },

  async agentRequest(): Promise<AgentRequest> {
    return (await request('/agents/request')).json();
  },

  async approveAgent(approval: AgentApproval): Promise<{ url: string }> {
    return (await post('/agents/request/approve', approval)).json();
  },

  async refuseAgent(): Promise<{ url: string }> {
    return (await post('/agents/request/refuse', {})).json();
  },

  async createAgentToken(wanted: NewAgentToken): Promise<{ token: string }> {
    return (await post('/agents/tokens', wanted)).json();
  },

  async disconnectAgent(id: string): Promise<void> {
    await request(`/agents/${id}`, { method: 'DELETE' });
  },

  async pullRequest(address: PullRequestAddress): Promise<PullRequestDetails> {
    return (await request(pathOf(address))).json();
  },

  async changedFiles(address: PullRequestAddress): Promise<ChangedFiles> {
    return (await request(`${pathOf(address)}/files`)).json();
  },

  async pullRequestOptions(address: PullRequestAddress): Promise<PullRequestOptions> {
    return (await request(`${pathOf(address)}/options`)).json();
  },

  async actOnPullRequest({ id, ...address }: PullRequest, action: PullRequestAction): Promise<PullRequestDetails | null> {
    const answer = await post(`${pathOf(address)}/actions`, { id, action });
    return answer.status === 204 ? null : answer.json();
  },

  async disconnectCodeHost(): Promise<void> {
    await request('/code-host', { method: 'DELETE' });
  },

  async search(query: string, signal: AbortSignal): Promise<SearchResult[]> {
    return (await request(`/search?query=${encodeURIComponent(query)}`, { signal })).json();
  },
};

function pathOf({ repository, number }: PullRequestAddress): string {
  return `/pull-requests/${repository}/${number}`;
}

async function* textChunks(body: ReadableStream<Uint8Array<ArrayBuffer>>): AsyncGenerator<string> {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      return;
    }
    yield value;
  }
}
