export interface UserObject {
  gid: string;
  name: string;
  email: string;
  token: string;
  isGuest: boolean;
}

export interface TeamObject {
  gid: string;
  name: string;
}

export interface TagObject {
  gid: string;
  name: string;
  color: string;
}

export interface EnumOption {
  gid: string;
  name: string;
  color: string;
}

export interface FieldObject {
  gid: string;
  name: string;
  type: 'enum' | 'multi_enum' | 'number' | 'text' | 'date' | 'people' | 'custom_id';
  options: EnumOption[];
}

export interface SectionObject {
  gid: string;
  name: string;
  taskIds: string[];
}

export interface ProjectObject {
  gid: string;
  name: string;
  color: string;
  teamId: string | null;
  ownerId: string | null;
  memberIds: string[];
  isPrivate: boolean;
  startOn: string | null;
  dueOn: string | null;
  statusType: string | null;
  fieldIds: string[];
  sections: SectionObject[];
  keyPrefix: string | null;
}

export type FieldValue = string | number | string[] | { date: string } | null;

export interface TaskObject {
  gid: string;
  name: string;
  htmlNotes: string;
  completed: boolean;
  completedAt: string | null;
  createdAt: string;
  modifiedAt: string;
  createdById: string;
  assigneeId: string | null;
  followerIds: string[];
  startOn: string | null;
  dueOn: string | null;
  parentId: string | null;
  childIds: string[];
  tagIds: string[];
  projectIds: string[];
  blockedByIds: string[];
  fieldValues: Record<string, FieldValue>;
}

export interface StoryObject {
  gid: string;
  taskId: string;
  type: 'comment' | 'system';
  subtype: string;
  text: string;
  htmlText: string;
  createdAt: string;
  createdById: string;
}

export interface AttachmentObject {
  gid: string;
  taskId: string;
  name: string;
  type: string;
  content: Uint8Array<ArrayBuffer>;
  createdAt: string;
}

export interface NotificationObject {
  gid: string;
  userId: string;
  taskId: string;
  subtype: string;
  createdAt: string;
  createdById: string;
  read: boolean;
}

export interface Reference {
  gid: string;
  resource_type: string;
}

export interface EventObject {
  user: Reference | null;
  created_at: string;
  type: string;
  action: 'changed' | 'added' | 'removed' | 'deleted';
  resource: Reference;
  parent: Reference | null;
}
