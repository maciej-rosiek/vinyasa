import type {
  Description,
  Label,
  ManagementCommand,
  Notification,
  Placement,
  Project,
  SearchResult,
  Task,
  TaskCommand,
  Team,
  Thread,
  User,
  Workspace,
  WorkspaceRole,
} from '@vinyasa/core';

export interface OAuthCredentials {
  kind: 'oauth';
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

export type Credentials = { kind: 'token'; token: string } | OAuthCredentials;

export interface AccountWorkspace extends Workspace {
  role?: WorkspaceRole;
}

export interface Account {
  user: User;
  workspaces: AccountWorkspace[];
}

export interface Directory {
  isGuest: boolean;
  users: User[];
  teams: Team[];
  labels: Label[];
}

export type ProjectSummary = Omit<
  Project,
  'statuses' | 'properties' | 'statusField' | 'priorities' | 'hasEstimate' | 'settings' | 'loaded'
>;

export type SnapshotPlacement = Omit<Placement, 'position'> & { position: number | null };

export interface TaskSnapshot {
  task: Omit<Task, 'placements'> & { placements: SnapshotPlacement[] };
  description: Description;
}

export interface ProjectSnapshot {
  project: Project;
  tasks: TaskSnapshot[];
  cursor: string;
}

export type ProjectChanges =
  | { kind: 'expired' }
  | {
      kind: 'changes';
      cursor: string;
      projectChanged: boolean;
      changedTaskIds: string[];
      deletedTaskIds: string[];
      discussedTaskIds: string[];
    };

export interface TaskDetails {
  thread: Thread;
  children: TaskSnapshot[];
}

export interface UploadedFile {
  name: string;
  type: string;
  content: Blob;
}

export type StoredAttachment = { kind: 'link'; url: string } | ({ kind: 'content' } & UploadedFile);

export interface CommandResult {
  createdId: string | null;
  alertedUserIds?: string[];
  deletedTaskIds?: string[];
  changedTaskIds?: string[];
  changedProjectIds?: string[];
}

export interface ManagementResult {
  deletedTaskIds: string[];
  changedTaskIds: string[];
}

export interface WorkspaceManager {
  memberIds(workspaceId: string): Promise<string[]>;
  execute(workspaceId: string, command: ManagementCommand): Promise<ManagementResult>;
}

export interface ProviderConnection {
  manager: WorkspaceManager | null;
  background(): ProviderConnection;
  account(): Promise<Account>;
  directory(workspaceId: string): Promise<Directory>;
  projects(workspaceId: string): Promise<ProjectSummary[]>;
  project(projectId: string): Promise<Project>;
  loadProject(projectId: string): Promise<ProjectSnapshot>;
  changes(projectId: string, cursor: string): Promise<ProjectChanges>;
  taskOrder(projectId: string, statusId: string): Promise<string[] | null>;
  task(taskId: string): Promise<TaskSnapshot>;
  taskDetails(taskId: string): Promise<TaskDetails>;
  subIssues(taskId: string): Promise<TaskSnapshot[]>;
  assignedTasks(workspaceId: string): Promise<TaskSnapshot[]>;
  notifications(workspaceId: string): Promise<Notification[]>;
  markNotifications(workspaceId: string, notificationIds: string[], read: boolean): Promise<void>;
  execute(workspaceId: string, command: TaskCommand, task: Task | null, fieldProjectIds: string[]): Promise<CommandResult>;
  search(workspaceId: string, query: string): Promise<SearchResult[]>;
  attachment(attachmentId: string): Promise<StoredAttachment | null>;
  upload(taskId: string, file: UploadedFile): Promise<void>;
  subscribe(projectId: string, callbackUrl: string): Promise<void>;
}

export interface ProviderHost {
  settingsOf(projectId: string): Promise<Record<string, string>>;
  saveCredentials(credentials: Credentials): Promise<void>;
}

export interface OAuthRequest {
  redirectUrl: string;
  state: string;
  codeChallenge: string;
}

export interface OAuthSupport {
  authorizeUrl(request: OAuthRequest): string;
  exchange(answer: { code: string; redirectUrl: string; codeVerifier: string }): Promise<Credentials>;
}

export interface RefreshingOAuth extends OAuthSupport {
  refresh(credentials: OAuthCredentials): Promise<OAuthCredentials>;
}

export interface WebhookDelivery {
  header(name: string): string | undefined;
  body: string;
  secret: string | null;
}

export interface WebhookAnswer {
  status: 200 | 401;
  headers: Record<string, string>;
  secret: string | null;
  changed: boolean;
}

export interface Provider {
  id: string;
  name: string;
  isBuiltIn: boolean;
  token: { label: string; helpUrl: string } | null;
  oauth: OAuthSupport | null;
  connect(credentials: Credentials, host: ProviderHost): ProviderConnection;
  receiveWebhook(delivery: WebhookDelivery): WebhookAnswer;
  taskIdsIn(text: string): string[];
}

export type ProviderFailure = 'unauthorized' | 'notFound' | 'rejected' | 'unavailable';

export class ProviderError extends Error {
  readonly failure: ProviderFailure;

  constructor(failure: ProviderFailure, message: string) {
    super(message);
    this.failure = failure;
  }
}

export function isGone(error: unknown): boolean {
  return error instanceof ProviderError && error.failure === 'notFound';
}
