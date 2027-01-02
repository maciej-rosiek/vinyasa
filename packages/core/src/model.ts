import type { PullRequest, ReviewRequests } from './pull-requests.ts';
import type { RichNode } from './rich-text.ts';

export const STATUS_KINDS = ['triage', 'backlog', 'unstarted', 'started', 'completed', 'canceled'] as const;

export type StatusKind = (typeof STATUS_KINDS)[number];

export type Priority = 0 | 1 | 2 | 3 | 4;

export interface Workspace {
  id: string;
  name: string;
}

export const WORKSPACE_ROLES = ['owner', 'admin', 'member'] as const;

export type WorkspaceRole = (typeof WORKSPACE_ROLES)[number];

export interface User {
  id: string;
  name: string;
  email: string | null;
  photo: string | null;
}

export interface Team {
  id: string;
  name: string;
}

export interface Label {
  id: string;
  name: string;
  color: string;
}

export interface Status {
  id: string;
  name: string;
  kind: StatusKind;
}

export interface PropertyOption {
  id: string;
  name: string;
  color: string;
}

export type PropertyType = 'select' | 'multiSelect' | 'number' | 'text' | 'date' | 'people' | 'readOnly';

export interface Property {
  id: string;
  name: string;
  type: PropertyType;
  options: PropertyOption[];
}

export type PropertyValue = string | number | string[] | null;

export interface ProjectSetting {
  key: string;
  label: string;
  help: string;
  value: string;
  choices: { value: string; label: string }[];
}

export const PROJECT_HEALTHS = ['onTrack', 'atRisk', 'offTrack', 'onHold', 'complete'] as const;

export type ProjectHealth = (typeof PROJECT_HEALTHS)[number];

export interface Project {
  id: string;
  teamId: string | null;
  name: string;
  color: string;
  ownerId: string | null;
  memberIds: string[];
  startOn: string | null;
  dueOn: string | null;
  health: ProjectHealth | null;
  url: string;
  isPrivate?: boolean;
  statuses: Status[];
  statusLabel?: string;
  properties: Property[];
  keyPropertyIds?: string[];
  statusField: Property | null;
  priorities: Priority[];
  hasEstimate: boolean;
  settings: ProjectSetting[];
  loaded: boolean;
}

export interface Placement {
  projectId: string;
  statusId: string;
  statusName: string;
  statusKind: StatusKind;
  position: number;
}

export interface Task {
  id: string;
  key: string | null;
  title: string;
  statusKind: StatusKind;
  placements: Placement[];
  priority: Priority;
  estimate: number | null;
  labelIds: string[];
  assigneeId: string | null;
  creatorId: string | null;
  subscriberIds: string[];
  startOn: string | null;
  dueOn: string | null;
  parentId: string | null;
  childCount: number;
  childPosition: number | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  properties: Record<string, PropertyValue>;
  url: string;
}

export interface Description {
  id: string;
  body: RichNode;
  editable: boolean;
}

export interface Activity {
  id: string;
  kind: 'comment' | 'event';
  authorId: string | null;
  authorName: string;
  createdAt: string;
  body: RichNode;
}

export interface Attachment {
  id: string;
  name: string;
  isImage: boolean;
  createdAt: string;
  url: string;
}

export interface Thread {
  id: string;
  activities: Activity[];
  attachments: Attachment[];
  blockedByIds: string[];
  blockingIds: string[];
}

export type NotificationKind = 'comment' | 'assigned' | 'mention' | 'completed' | 'due' | 'other';

export interface Notification {
  id: string;
  taskId: string | null;
  title: string;
  kind: NotificationKind;
  summary: string;
  actorId: string | null;
  createdAt: string;
  read: boolean;
}

export type ViewSharing = 'readable' | 'editable';

export interface View {
  id: string;
  name: string;
  source: string;
  display: string;
  createdAt: string;
  ownerId?: string | undefined;
  sharing?: ViewSharing | undefined;
}

const PROJECT_SOURCE = 'project:';

export function projectSource(projectId: string): string {
  return `${PROJECT_SOURCE}${projectId}`;
}

export function projectIdOfSource(source: string): string | null {
  return source.startsWith(PROJECT_SOURCE) ? source.slice(PROJECT_SOURCE.length) : null;
}

export interface Favorite {
  id: string;
  projectId: string;
  createdAt: string;
}

export interface RecordTypes {
  user: User;
  team: Team;
  label: Label;
  project: Project;
  task: Task;
  description: Description;
  thread: Thread;
  notification: Notification;
  view: View;
  favorite: Favorite;
  pullRequest: PullRequest;
  reviewRequests: ReviewRequests;
}

export type RecordKind = keyof RecordTypes;

export const RECORD_KINDS = [
  'user',
  'team',
  'label',
  'project',
  'task',
  'description',
  'thread',
  'notification',
  'view',
  'favorite',
  'pullRequest',
  'reviewRequests',
] as const satisfies readonly RecordKind[];

export const PERSONAL_STATUSES: Status[] = [
  { id: 'open', name: 'To do', kind: 'unstarted' },
  { id: 'done', name: 'Done', kind: 'completed' },
];

export function isClosed(kind: StatusKind): boolean {
  return kind === 'completed' || kind === 'canceled';
}

export const POSITION_STEP = 1024;

export function positionBetween(above: number | null, below: number | null): number {
  if (above !== null && below !== null) {
    return (above + below) / 2;
  }
  if (below !== null) {
    return below - POSITION_STEP;
  }
  return above === null ? topPosition() : above + POSITION_STEP;
}

export function positionAmongSiblings({ childPosition, createdAt }: Task): number {
  return childPosition ?? Date.parse(createdAt);
}

export function topPosition(): number {
  return -Date.now();
}
