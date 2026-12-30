import { useEffect, useRef } from 'react';

const CHORD_MS = 900;
const TEXT_KEYS: ReadonlySet<string> = new Set(['mod+a', 'mod+z', 'mod+shift+z', 'mod+b', 'mod+backspace']);

export type Bindings = Record<string, (event: KeyboardEvent) => void>;

interface Layer {
  bindings: { current: Bindings };
  isModal: boolean;
}

const layers: Layer[] = [];
let chordStart: { key: string; at: number } | null = null;

export function useShortcuts(bindings: Bindings, { isModal = false }: { isModal?: boolean } = {}): void {
  const current = useRef(bindings);
  useEffect(() => {
    current.current = bindings;
  });
  useEffect(() => {
    const layer: Layer = { bindings: current, isModal };
    layers.push(layer);
    return () => void layers.splice(layers.indexOf(layer), 1);
  }, [isModal]);
}

window.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || event.isComposing) {
    return;
  }
  const key = nameOf(event);
  if (isTyping(event.target) && (!key.startsWith('mod+') || TEXT_KEYS.has(key)) && key !== 'escape') {
    return;
  }
  if (key === 'enter' && isControl(event.target)) {
    return;
  }
  const chord = chordStart && Date.now() - chordStart.at < CHORD_MS ? `${chordStart.key} ${key}` : null;
  chordStart = null;
  for (const { bindings, isModal } of layers.toReversed().toSorted((left, right) => Number(right.isModal) - Number(left.isModal))) {
    const action = (chord === null ? undefined : bindings.current[chord]) ?? bindings.current[key];
    if (action) {
      event.preventDefault();
      action(event);
      return;
    }
    if (isModal) {
      return;
    }
  }
  if (/^[a-z]$/.test(key)) {
    chordStart = { key, at: Date.now() };
  }
});

function nameOf(event: KeyboardEvent): string {
  const key = event.key.toLowerCase();
  const isLetter = /^[a-z]$/.test(key) || key.length > 1;
  return [event.metaKey || event.ctrlKey ? 'mod+' : '', event.altKey ? 'alt+' : '', event.shiftKey && isLetter ? 'shift+' : '', key].join(
    '',
  );
}

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea, select') !== null);
}

function isControl(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.closest('button, a[href]') !== null;
}
