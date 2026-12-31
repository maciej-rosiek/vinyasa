import type { z } from 'zod';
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

export function keptInTab<Schema extends z.ZodType>(
  key: string,
  schema: Schema,
  read: () => z.input<Schema>,
): z.output<Schema> | undefined {
  const name = `vinyasa.${key}`;
  window.addEventListener('pagehide', () => {
    try {
      sessionStorage.setItem(name, JSON.stringify(read()));
    } catch {
      return;
    }
  });
  try {
    return schema.safeParse(JSON.parse(sessionStorage.getItem(name) ?? 'null')).data;
  } catch {
    return undefined;
  }
}

export function storedChoice<Choice extends string>(key: string, choices: readonly Choice[], fallback: Choice): SharedValue<Choice> {
  const stored = readStored(key);
  const shared = new SharedValue(choices.find((choice) => choice === stored) ?? fallback);
  shared.subscribe(() => writeStored(key, shared.value));
  return shared;
}

export function storedFlag(key: string, fallback: boolean): SharedValue<boolean> {
  const stored = readStored(key);
  const shared = new SharedValue(stored === null ? fallback : stored === '1');
  shared.subscribe(() => writeStored(key, shared.value ? '1' : '0'));
  return shared;
}
