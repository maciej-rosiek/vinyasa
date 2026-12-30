import { useSyncExternalStore } from 'react';

type Listener = () => void;

export class SharedValue<T> {
  #value: T;
  readonly #listeners = new Set<Listener>();

  constructor(value: T) {
    this.#value = value;
  }

  get value(): T {
    return this.#value;
  }

  set(value: T): void {
    if (!Object.is(this.#value, value)) {
      this.#value = value;
      this.#listeners.forEach((listener) => listener());
    }
  }

  readonly subscribe = (listener: Listener): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };
}

export function useShared<T, Selected>(shared: SharedValue<T>, select: (value: T) => Selected): Selected {
  return useSyncExternalStore(shared.subscribe, () => select(shared.value));
}

export function useSharedValue<T>(shared: SharedValue<T>): T {
  return useSyncExternalStore(shared.subscribe, () => shared.value);
}
