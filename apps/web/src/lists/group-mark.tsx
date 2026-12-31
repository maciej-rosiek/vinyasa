import type { GroupValue } from '@vinyasa/lists';
import { CalendarDays } from 'lucide-react';
import { useRecord } from '../replica/index.ts';
import { Dot, ProjectMark } from '../pickers/options.tsx';
import { Avatar } from '../ui/avatar.tsx';
import { PriorityIcon, StatusIcon } from '../ui/icons.tsx';

export function GroupMark({ value }: { value: GroupValue }) {
  switch (value.field) {
    case 'status':
      return <StatusIcon kind={value.status.kind} progress={value.progress} />;
    case 'kind':
      return <StatusIcon kind={value.kind} />;
    case 'assignee':
      return <UserMark userId={value.userId} />;
    case 'priority':
      return <PriorityIcon priority={value.priority} />;
    case 'project':
      return <ProjectGroupMark projectId={value.projectId} />;
    case 'label':
      return <LabelMark labelId={value.labelId} />;
    case 'property':
      return <Dot color={value.option?.color ?? 'var(--line-strong)'} />;
    case 'due':
      return <CalendarDays size={14} className="text-ink-faint" />;
    case 'none':
      return null;
  }
}

function UserMark({ userId }: { userId: string | null }) {
  return <Avatar user={useRecord('user', userId)} />;
}

function ProjectGroupMark({ projectId }: { projectId: string | null }) {
  return <ProjectMark color={useRecord('project', projectId)?.color ?? 'var(--ink-faint)'} />;
}

function LabelMark({ labelId }: { labelId: string | null }) {
  return <Dot color={useRecord('label', labelId)?.color ?? 'var(--line-strong)'} />;
}
