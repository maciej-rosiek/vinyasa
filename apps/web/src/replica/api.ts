import { HOME } from '@vinyasa/core';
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
  Invitation,
  InvitationPreview,
  NewInvitation,
  NewWorkspace,
  SearchResult,
  SentInvitation,
  SessionAnswer,
  WorkspaceDetails,
  WorkspaceMember,
  WorkspaceOverview,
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

function send(method: 'POST' | 'PUT', path: string, body: unknown): Promise<Response> {
  return request(path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
}

function post(path: string, body: unknown): Promise<Response> {
  return send('POST', path, body);
}

export const api = {
  async session(): Promise<SessionAnswer> {
    return (await request('/session')).json();
  },

  async signOut(): Promise<void> {
    await request('/session', { method: 'DELETE' });
  },

  async workspaces(): Promise<WorkspaceOverview> {
    return (await request('/workspaces')).json();
  },

  async createWorkspace(workspace: NewWorkspace): Promise<{ key: string }> {
    return (await post('/workspaces', workspace)).json();
  },

  async openWorkspace(key: string): Promise<void> {
    await post(`${pathOfWorkspace(key)}/open`, {});
  },

  async closeWorkspace(key: string): Promise<void> {
    await post(`${pathOfWorkspace(key)}/close`, {});
  },

  async workspace(key: string): Promise<WorkspaceDetails> {
    return (await request(pathOfWorkspace(key))).json();
  },

  async renameWorkspace(key: string, name: string): Promise<void> {
    await send('PUT', pathOfWorkspace(key), { name });
  },

  async deleteWorkspace(key: string): Promise<void> {
    await request(pathOfWorkspace(key), { method: 'DELETE' });
  },

  async invite(key: string, invitation: NewInvitation): Promise<SentInvitation> {
    return (await post(`${pathOfWorkspace(key)}/invitations`, invitation)).json();
  },

  async takeInvitationBack(key: string, { id }: Invitation): Promise<void> {
    await request(`${pathOfWorkspace(key)}/invitations/${id}`, { method: 'DELETE' });
  },

  async changeRole(key: string, { personId, role }: Pick<WorkspaceMember, 'personId' | 'role'>): Promise<void> {
    await send('PUT', `${pathOfWorkspace(key)}/members/${personId}`, { role });
  },

  async removeMember(key: string, personId: string): Promise<void> {
    await request(`${pathOfWorkspace(key)}/members/${personId}`, { method: 'DELETE' });
  },

  async invitation(token: string): Promise<InvitationPreview> {
    return (await post('/workspaces/invitation', { token })).json();
  },

  async join(token: string): Promise<{ key: string }> {
    return (await post('/workspaces/join', { token })).json();
  },

  async renamePerson(name: string): Promise<void> {
    await send('PUT', '/workspaces/person', { name });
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

  async *pull(workspace: string, cursor: number): AsyncGenerator<PullLine[]> {
    const { body } = await post(`${pathOfRecords(workspace)}/pull`, { cursor });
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

  async run(workspace: string, commands: CommandEnvelope[]): Promise<CommandOutcome[]> {
    return (await post(`${pathOfRecords(workspace)}/commands`, { commands })).json();
  },

  async openTask(workspace: string, taskId: string): Promise<RecordLine[]> {
    return (await request(`${pathOfRecords(workspace)}/tasks/${taskId}/open`, { method: 'POST' })).json();
  },

  async loadSubIssues(workspace: string, taskIds: string[]): Promise<RecordLine[]> {
    return (await post(`${pathOfRecords(workspace)}/tasks/sub-issues`, { taskIds })).json();
  },

  async upload(workspace: string, taskId: string, file: File): Promise<RecordLine[]> {
    const form = new FormData();
    form.set('file', file);
    return (await request(`${pathOfRecords(workspace)}/tasks/${taskId}/attachments`, { method: 'POST', body: form })).json();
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

  async search(workspace: string, query: string, signal: AbortSignal): Promise<SearchResult[]> {
    return (await request(`${pathOfRecords(workspace)}/search?query=${encodeURIComponent(query)}`, { signal })).json();
  },
};

function pathOfWorkspace(key: string): string {
  return `/workspaces/${encodeURIComponent(key)}`;
}

function pathOfRecords(workspace: string): string {
  return workspace === HOME ? `/${HOME}` : `/w/${encodeURIComponent(workspace)}`;
}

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
