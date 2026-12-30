import { SharedValue } from '../ui/keyed-state.ts';
import { selection } from '../tasks/targets.ts';

const THRESHOLD_PX = 5;
const SCROLL_ZONE_PX = 60;
const SCROLL_STEP_PX = 14;

export interface DropTarget {
  groupId: string;
  taskId: string | null;
  edge: 'above' | 'below';
}

export interface Drag {
  taskIds: string[];
  fromGroupId: string;
}

export const drag = new SharedValue<Drag | null>(null);
export const dropTarget = new SharedValue<DropTarget | null>(null);

export interface DragStart {
  taskId: string;
  groupId: string;
  onDrop(drag: Drag, target: DropTarget): void;
}

export function startDrag(event: React.PointerEvent, { taskId, groupId, onDrop }: DragStart): void {
  if (event.button !== 0 || event.pointerType === 'touch') {
    return;
  }
  const origin = { x: event.clientX, y: event.clientY };
  let ghost: HTMLElement | null = null;
  let point = origin;
  let frame = 0;

  const step = () => {
    if (ghost) {
      ghost.style.transform = `translate(${point.x + 12}px, ${point.y + 8}px)`;
      updateTarget(point);
      scrollNear(point);
    }
    frame = requestAnimationFrame(step);
  };
  const onMove = (move: PointerEvent) => {
    point = { x: move.clientX, y: move.clientY };
    if (!ghost && Math.hypot(point.x - origin.x, point.y - origin.y) > THRESHOLD_PX) {
      const taskIds = selection.value.has(taskId) ? [...selection.value] : [taskId];
      drag.set({ taskIds, fromGroupId: groupId });
      ghost = createGhost(taskId, taskIds.length);
      frame = requestAnimationFrame(step);
    }
  };
  const finish = (isDropped: boolean) => {
    cancelAnimationFrame(frame);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    window.removeEventListener('keydown', onKey, true);
    if (ghost) {
      ghost.remove();
      window.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', swallow, true));
    }
    const [dragged, target] = [drag.value, dropTarget.value];
    drag.set(null);
    dropTarget.set(null);
    if (isDropped && dragged && target) {
      onDrop(dragged, target);
    }
  };
  const onUp = () => {
    if (ghost) {
      updateTarget(point);
    }
    finish(true);
  };
  const onCancel = () => finish(false);
  const onKey = (key: KeyboardEvent) => {
    if (key.key === 'Escape') {
      key.stopPropagation();
      finish(false);
    }
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
  window.addEventListener('keydown', onKey, true);
}

function swallow(event: Event): void {
  event.stopPropagation();
  event.preventDefault();
}

function createGhost(taskId: string, count: number): HTMLElement {
  const ghost = document.createElement('div');
  ghost.className =
    'fixed top-0 left-0 z-[90] pointer-events-none max-w-80 truncate rounded-md bg-raised px-3 py-1.5 font-medium shadow-popover';
  const title = document.querySelector(`[data-task-id="${CSS.escape(taskId)}"] [data-title]`)?.textContent ?? '';
  ghost.textContent = count > 1 ? `${count} issues` : title;
  document.body.append(ghost);
  return ghost;
}

function updateTarget({ x, y }: { x: number; y: number }): void {
  const under = document.elementFromPoint(x, y);
  const group = under?.closest<HTMLElement>('[data-group-id]');
  const groupId = group?.dataset.groupId;
  if (groupId === undefined) {
    dropTarget.set(null);
    return;
  }
  const row = under?.closest<HTMLElement>('[data-task-id]');
  const bounds = row?.getBoundingClientRect();
  const taskId = row?.dataset.taskId ?? null;
  const edge = bounds && y > bounds.top + bounds.height / 2 ? 'below' : 'above';
  const current = dropTarget.value;
  if (current?.groupId !== groupId || current.taskId !== taskId || current.edge !== edge) {
    dropTarget.set({ groupId, taskId, edge });
  }
}

function scrollNear({ x, y }: { x: number; y: number }): void {
  for (const area of document.querySelectorAll('[data-drag-scroll]')) {
    const { top, bottom, left, right } = area.getBoundingClientRect();
    const isOver = x > left && x < right && y > top && y < bottom;
    if (!isOver) {
      continue;
    }
    if (area.scrollHeight > area.clientHeight) {
      area.scrollTop += y < top + SCROLL_ZONE_PX ? -SCROLL_STEP_PX : y > bottom - SCROLL_ZONE_PX ? SCROLL_STEP_PX : 0;
    }
    if (area.scrollWidth > area.clientWidth) {
      area.scrollLeft += x < left + SCROLL_ZONE_PX ? -SCROLL_STEP_PX : x > right - SCROLL_ZONE_PX ? SCROLL_STEP_PX : 0;
    }
  }
}
