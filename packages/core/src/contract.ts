import { z } from 'zod';
import { commandSchema } from './commands.ts';
import type { RecordKind, RecordTypes, Workspace } from './model.ts';
import type { CodeHostInfo } from './pull-requests.ts';

export type RecordLine = { [Kind in RecordKind]: { kind: Kind; id: string; revision: number; data: RecordTypes[Kind] | null } }[RecordKind];

export interface CursorLine {
  cursor: number;
}

export type PullLine = RecordLine | CursorLine;

export const pullSchema = z.object({ cursor: z.number().int().min(0) });

export const subIssuesRequestSchema = z.object({ taskIds: z.array(z.string().min(1).max(100)).min(1).max(50) });

export const commandRequestSchema = z.object({
  commands: z
    .array(z.object({ id: z.string().min(1).max(100), command: commandSchema }))
    .min(1)
    .max(500),
});

export type CommandEnvelope = z.infer<typeof commandRequestSchema>['commands'][number];

export type CommandOutcome =
  | { id: string; ok: true; createdId: string | null; lines: RecordLine[] }
  | { id: string; ok: false; message: string; retry: boolean };

export const focusSchema = z.object({ projectIds: z.array(z.string()).max(20) });

export type Focus = z.infer<typeof focusSchema>;

export type LiveMessage = { type: 'changed' } | { type: 'sessionChanged' } | { type: 'signedOut' };

export type SignInMethodKind = 'google' | 'github' | 'openid' | 'provider';

export interface SignInMethodInfo {
  id: string;
  label: string;
  kind: SignInMethodKind;
}

export interface ProviderInfo {
  id: string;
  name: string;
  oauth: boolean;
  token: { label: string; helpUrl: string } | null;
}

export interface SignInOptions {
  methods: SignInMethodInfo[];
  email: boolean;
  tokenProviders: ProviderInfo[];
  demoToken: string | null;
}

export interface Person {
  email: string;
  name: string;
}

export interface SessionInfo {
  person: Person;
  userId: string;
  provider: { id: string; name: string };
  workspace: Workspace;
  workspaces: Workspace[];
  hasAgents: boolean;
  codeHost?: CodeHostInfo | null;
}

export type SessionAnswer =
  | { state: 'signedOut'; options: SignInOptions }
  | { state: 'unconnected'; person: Person; providers: ProviderInfo[] }
  | { state: 'connected'; session: SessionInfo };

export interface SearchResult {
  id: string;
  title: string;
}

export const agentAccessSchema = z.enum(['read', 'write']);

export type AgentAccess = z.infer<typeof agentAccessSchema>;

export interface AgentRequest {
  id: string;
  appName: string;
  appHost: string | null;
  returnsTo: string;
  returnsToThisComputer: boolean;
  access: AgentAccess;
}

export const agentApprovalSchema = z.object({ requestId: z.string(), access: agentAccessSchema });

export type AgentApproval = z.infer<typeof agentApprovalSchema>;

export const newAgentTokenSchema = z.object({
  name: z.string().trim().min(1).max(100),
  access: agentAccessSchema,
  days: z.number().int().min(1).max(90),
});

export type NewAgentToken = z.infer<typeof newAgentTokenSchema>;

export interface Agent {
  id: string;
  kind: 'app' | 'token';
  name: string;
  access: AgentAccess;
  person: Person;
  isOwn: boolean;
  createdAt: number;
  usedAt: number | null;
  expiresAt: number;
}

export interface AgentLogEntry {
  id: string;
  at: number;
  agentName: string;
  personName: string;
  isOwn: boolean;
  action: string;
  taskId: string | null;
  taskTitle: string | null;
  problem: string | null;
}

export interface AgentOverview {
  url: string;
  acceptsApps: boolean;
  acceptsTokens: boolean;
  isAdmin: boolean;
  agents: Agent[];
  log: AgentLogEntry[];
}
