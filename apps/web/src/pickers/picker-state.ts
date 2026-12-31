import { SharedValue } from '../ui/keyed-state.ts';
import type { Anchor } from '../ui/popover.tsx';

export type PickerKind =
  | 'status'
  | 'priority'
  | 'assignee'
  | 'labels'
  | 'project'
  | 'dueOn'
  | 'startOn'
  | 'estimate'
  | 'property'
  | 'actions';

export interface OpenedPicker {
  kind: PickerKind;
  taskIds: string[];
  anchor: Anchor;
  projectId?: string | null;
  propertyId?: string;
}

export const openedPicker = new SharedValue<OpenedPicker | null>(null);

export function openPicker(picker: OpenedPicker): void {
  if (picker.taskIds.length > 0) {
    openedPicker.set(picker);
  }
}

export function closePicker(): void {
  openedPicker.set(null);
}

export function anchorOfTask(taskId: string | undefined, kind: PickerKind): Element | null {
  if (taskId === undefined) {
    return null;
  }
  const row = document.querySelector(`[data-task-id="${CSS.escape(taskId)}"]`);
  const scope = row ?? document.querySelector('[data-opened-task]');
  return scope?.querySelector(`[data-picker="${kind}"]`) ?? row?.querySelector('[data-title]') ?? null;
}
