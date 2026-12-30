import { SharedValue } from '../ui/keyed-state.ts';
import type { NewTask } from './actions.ts';

export const composer = new SharedValue<Partial<NewTask> | null>(null);

export function openComposer(defaults: Partial<NewTask> = {}): void {
  composer.set(defaults);
}
