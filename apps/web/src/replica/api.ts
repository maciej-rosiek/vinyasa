import type { CommandEnvelope, CommandOutcome, PullLine, RecordLine, SearchResult, SessionAnswer } from '@vinyasa/core';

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

  async redeemSignInLink(token: string): Promise<void> {
    await post('/sign-in/email/redeem', { token });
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

  async search(query: string, signal: AbortSignal): Promise<SearchResult[]> {
    return (await request(`/search?query=${encodeURIComponent(query)}`, { signal })).json();
  },
};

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
