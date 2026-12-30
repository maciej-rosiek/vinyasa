import { z } from 'zod';
import { commandSchema } from './commands.ts';
import type { RecordKind, RecordTypes, Workspace } from './model.ts';

export type RecordLine = { [Kind in RecordKind]: { kind: Kind; id: string; revision: number; data: RecordTypes[Kind] | null } }[RecordKind];

export interface CursorLine {
  cursor: number;
}

export type PullLine = RecordLine | CursorLine;

export const pullRequestSchema = z.object({ cursor: z.number().int().min(0) });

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

export type LiveMessage = { type: 'changed' } | { type: 'signedOut' };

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
}

export type SessionAnswer =
  | { state: 'signedOut'; options: SignInOptions }
  | { state: 'unconnected'; person: Person; providers: ProviderInfo[] }
  | { state: 'connected'; session: SessionInfo };

export interface SearchResult {
  id: string;
  title: string;
}
