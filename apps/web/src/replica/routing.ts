import { projectIdOfSource } from '@vinyasa/core';
import type { Command } from '@vinyasa/core';
import type { Store } from './store.ts';

export interface RoutedCommand {
  command: Command;
  workspace: string;
}

export function routed(command: Command, store: Store, wanted: string | undefined): RoutedCommand[] {
  if (command.type !== 'markNotifications') {
    const workspace = workspaceFor(command, store) ?? wanted ?? store.workspaces[0];
    return workspace === undefined ? [] : [{ command, workspace }];
  }
  const byWorkspace = Map.groupBy(command.notificationIds, (id) => store.workspaceOf('notification', id));
  return [...byWorkspace].flatMap(([workspace, notificationIds]) =>
    workspace === undefined ? [] : [{ command: { ...command, notificationIds }, workspace }],
  );
}

function workspaceFor(command: Command, store: Store): string | undefined {
  switch (command.type) {
    case 'createTask':
      return command.parentId === null
        ? command.projectId === null
          ? undefined
          : store.workspaceOf('project', command.projectId)
        : store.workspaceOf('task', command.parentId);
    case 'createProject':
      return undefined;
    case 'changeProjectSetting':
    case 'updateProject':
    case 'setProjectMember':
    case 'deleteProject':
      return store.workspaceOf('project', command.projectId);
    case 'saveLabel':
      return store.workspaceOf('label', command.label.id);
    case 'deleteLabel':
      return store.workspaceOf('label', command.labelId);
    case 'saveView':
      return store.workspaceOf('view', command.view.id) ?? store.workspaceOf('project', projectIdOfSource(command.view.source) ?? '');
    case 'deleteView':
      return store.workspaceOf('view', command.viewId);
    case 'addFavorite':
      return store.workspaceOf('project', command.favorite.projectId);
    case 'removeFavorite':
      return store.workspaceOf('favorite', command.favoriteId);
    case 'markNotifications':
      return undefined;
    default:
      return store.workspaceOf('task', command.taskId);
  }
}
