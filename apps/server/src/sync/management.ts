import { isGone } from '../providers/port.ts';
import type { Member } from './member.ts';
import type { ProjectSyncs } from './project-sync.ts';
import { syncProjectList } from './workspace-sync.ts';

export async function refreshGrantsOfColleagues(member: Member, colleague: (userId: string) => Promise<Member>): Promise<void> {
  const userIds = (await member.connection.manager?.memberIds(member.workspaceId)) ?? [];
  for (const userId of userIds) {
    await syncProjectListUnlessGone(userId === member.userId ? member : await colleague(userId));
  }
}

async function syncProjectListUnlessGone(member: Member): Promise<void> {
  try {
    await syncProjectList(member);
  } catch (error) {
    if (!isGone(error)) {
      throw error;
    }
  }
}

export async function forgetProject(syncs: ProjectSyncs, { replica }: Member, projectId: string): Promise<void> {
  await replica.change((draft) => draft.remove('project', projectId));
  await syncs.forget(replica.id, projectId);
}
