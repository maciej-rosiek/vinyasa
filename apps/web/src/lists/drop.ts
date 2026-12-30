import type { Actions } from '../tasks/actions.ts';
import type { Display } from './display.ts';
import type { Drag, DropTarget } from './drag.ts';
import type { TaskGroup } from './grouping.ts';

export function dropTasks(
  actions: Actions,
  groups: TaskGroup[],
  display: Display,
  projectId: string | null,
  dragged: Drag,
  target: DropTarget,
): void {
  const group = groups.find(({ id }) => id === target.groupId);
  if (!group || (target.taskId !== null && dragged.taskIds.includes(target.taskId))) {
    return;
  }
  const { value } = group;
  const isSameGroup = dragged.fromGroupId === group.id;
  if (value.field === 'status' && projectId !== null) {
    const keepsOrder = display.orderBy !== 'manual' || target.taskId === null;
    if (keepsOrder) {
      actions.setStatus(dragged.taskIds, projectId, value.status.id);
      return;
    }
    const others = group.tasks.filter(({ id }) => !dragged.taskIds.includes(id));
    const index = others.findIndex(({ id }) => id === target.taskId) + (target.edge === 'below' ? 1 : 0);
    actions.move(dragged.taskIds, {
      projectId,
      statusId: value.status.id,
      afterId: others[index - 1]?.id ?? null,
      beforeId: others[index]?.id ?? null,
    });
    return;
  }
  if (isSameGroup) {
    return;
  }
  switch (value.field) {
    case 'kind':
      actions.setStatusKind(dragged.taskIds, value.kind);
      break;
    case 'assignee':
      actions.update(dragged.taskIds, { assigneeId: value.userId });
      break;
    case 'priority':
      actions.update(dragged.taskIds, { priority: value.priority });
      break;
    case 'label':
      if (value.labelId !== null) {
        actions.setLabel(dragged.taskIds, value.labelId, true);
      }
      break;
    case 'project':
      if (value.projectId !== null) {
        actions.setProject(dragged.taskIds, value.projectId, true);
      }
      break;
    default:
      break;
  }
}
