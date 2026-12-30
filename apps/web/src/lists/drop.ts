import type { Actions } from '../tasks/actions.ts';
import { neighborsAtDrop } from '../tasks/arranging.ts';
import { showToast } from '../ui/toasts.tsx';
import type { Display } from './display.ts';
import type { Drag, DropTarget } from './drag.ts';
import { groupPath, hasSubgroups } from './grouping.ts';
import { isTreeGroup } from './trees.ts';
import type { GroupValue, TaskGroup } from './grouping.ts';

export function dropTasks(
  actions: Actions,
  groups: TaskGroup[],
  display: Display,
  projectId: string | null,
  dragged: Drag,
  target: DropTarget,
  onArrangeable: () => void,
): void {
  if (isTreeGroup(dragged.fromGroupId) || isTreeGroup(target.groupId)) {
    if (dragged.fromGroupId === target.groupId && target.taskId !== null) {
      actions.arrangeBeside(dragged.taskIds, { taskId: target.taskId, edge: target.edge });
    }
    return;
  }
  const path = groupPath(groups, target.groupId);
  const group = path.at(-1);
  if (!group || (target.taskId !== null && dragged.taskIds.includes(target.taskId))) {
    return;
  }
  const isSameGroup = dragged.fromGroupId === group.id;
  if (isSameGroup && target.taskId !== null && !isArrangeable(display, projectId)) {
    explainOrder(projectId, onArrangeable);
    return;
  }
  const { value } = group;
  if (value.field === 'status' && projectId !== null && display.orderBy === 'manual' && target.taskId !== null && path.length === 1) {
    const { taskId, edge } = target;
    const ids = group.tasks.map(({ id }) => id);
    const neighbors = neighborsAtDrop(ids, dragged.taskIds, { taskId, edge });
    if (neighbors) {
      actions.move(dragged.taskIds, { projectId, statusId: value.status.id, ...neighbors });
    }
    return;
  }
  const before = groupPath(groups, dragged.fromGroupId);
  const keyIn = (levels: TaskGroup[], level: number) => levels[level]?.id.slice(level === 0 ? 0 : levels[0]?.id.length);
  path
    .filter((_, level) => dragged.taskIds.length > 1 || keyIn(path, level) !== keyIn(before, level))
    .forEach((entered) => enter(actions, entered.value, projectId, dragged.taskIds));
}

function enter(actions: Actions, value: GroupValue, projectId: string | null, taskIds: string[]): void {
  switch (value.field) {
    case 'status':
      actions.setStatus(taskIds, projectId, value.status.id);
      break;
    case 'kind':
      actions.setStatusKind(taskIds, value.kind);
      break;
    case 'assignee':
      actions.update(taskIds, { assigneeId: value.userId });
      break;
    case 'priority':
      actions.update(taskIds, { priority: value.priority });
      break;
    case 'label':
      if (value.labelId !== null) {
        actions.setLabel(taskIds, value.labelId, true);
      }
      break;
    case 'project':
      if (value.projectId !== null) {
        actions.setProject(taskIds, value.projectId, true);
      }
      break;
    case 'property':
      if (value.property.type === 'select') {
        actions.update(taskIds, { properties: { [value.property.id]: value.option?.id ?? null } });
      }
      break;
    default:
      break;
  }
}

export function isArrangeable(display: Display, projectId: string | null): boolean {
  return projectId !== null && display.groupBy === 'status' && display.orderBy === 'manual' && !hasSubgroups(display);
}

function explainOrder(projectId: string | null, onArrangeable: () => void): void {
  if (projectId === null) {
    showToast({ title: 'This list has its own order', detail: 'Open a project or an issue to arrange its issues by hand.' });
    return;
  }
  showToast({
    title: 'The display options sort this list',
    detail: 'You can arrange issues by hand when they are grouped by status only, in manual order.',
    action: { label: 'Use the manual order', run: onArrangeable },
  });
}
