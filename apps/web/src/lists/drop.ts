import type { Actions } from '../tasks/actions.ts';
import { neighborsAtDrop } from '../tasks/arranging.ts';
import { showToast } from '../ui/toasts.tsx';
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
  onArrangeable: () => void,
): void {
  const group = groups.find(({ id }) => id === target.groupId);
  if (!group || (target.taskId !== null && dragged.taskIds.includes(target.taskId))) {
    return;
  }
  const { value } = group;
  const isSameGroup = dragged.fromGroupId === group.id;
  if (isSameGroup && target.taskId !== null && !isArrangeable(display, projectId)) {
    explainOrder(projectId, onArrangeable);
    return;
  }
  if (value.field === 'status' && projectId !== null) {
    if (display.orderBy !== 'manual' || target.taskId === null) {
      actions.setStatus(dragged.taskIds, projectId, value.status.id);
      return;
    }
    const { taskId, edge } = target;
    const ids = group.tasks.map(({ id }) => id);
    const neighbors = neighborsAtDrop(ids, dragged.taskIds, { taskId, edge });
    if (neighbors) {
      actions.move(dragged.taskIds, { projectId, statusId: value.status.id, ...neighbors });
    }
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
    case 'property':
      if (value.property.type === 'select') {
        actions.update(dragged.taskIds, { properties: { [value.property.id]: value.option?.id ?? null } });
      }
      break;
    default:
      break;
  }
}

export function isArrangeable({ groupBy, orderBy }: Display, projectId: string | null): boolean {
  return projectId !== null && groupBy === 'status' && orderBy === 'manual';
}

function explainOrder(projectId: string | null, onArrangeable: () => void): void {
  if (projectId === null) {
    showToast({ title: 'This list has its own order', detail: 'Open a project or an issue to arrange its issues by hand.' });
    return;
  }
  showToast({
    title: 'The display options sort this list',
    detail: 'You can arrange issues by hand when they are grouped by status, in manual order.',
    action: { label: 'Use the manual order', run: onArrangeable },
  });
}
