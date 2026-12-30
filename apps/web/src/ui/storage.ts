import { SharedValue } from './keyed-state.ts';

export function readStored(key: string): string | null {
  try {
    return localStorage.getItem(`vinyasa.${key}`);
  } catch {
    return null;
  }
}

export function writeStored(key: string, value: string): void {
  try {
    localStorage.setItem(`vinyasa.${key}`, value);
  } catch {
    return;
  }
}

export function storedFlag(key: string, fallback: boolean): SharedValue<boolean> {
  const stored = readStored(key);
  const shared = new SharedValue(stored === null ? fallback : stored === '1');
  shared.subscribe(() => writeStored(key, shared.value ? '1' : '0'));
  return shared;
}
