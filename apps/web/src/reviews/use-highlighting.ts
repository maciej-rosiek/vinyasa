import type { ChangedFile } from '@vinyasa/core';
import { startTransition, useEffect, useReducer } from 'react';
import { hunksOf } from './patch.ts';
import type { DiffLine } from './patch.ts';

const MAX_LINES = 5_000;

type HtmlOfLine = ReadonlyMap<DiffLine, string>;

const loadHighlighter = () => import('./highlighter.ts');
const known = new WeakMap<ChangedFile, HtmlOfLine>();
const NONE: HtmlOfLine = new Map();

export function preloadHighlighter(): void {
  void loadHighlighter();
}

export function useHighlighting(file: ChangedFile): HtmlOfLine {
  const [, refresh] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    if (known.has(file)) {
      return;
    }
    let isCurrent = true;
    void highlight(file).then(() => isCurrent && startTransition(refresh));
    return () => {
      isCurrent = false;
    };
  }, [file]);
  return known.get(file) ?? NONE;
}

async function highlight(file: ChangedFile): Promise<void> {
  const { highlightLines, languageOf } = await loadHighlighter();
  const language = languageOf(file.path);
  const hunks = hunksOf(file);
  const html = new Map<DiffLine, string>();
  if (language !== undefined && hunks.reduce((sum, { lines }) => sum + lines.length, 0) <= MAX_LINES) {
    for (const { lines } of hunks) {
      for (const hidden of ['added', 'removed'] as const) {
        const side = lines.filter(({ kind }) => kind !== hidden);
        const highlighted = highlightLines(
          side.map(({ text }) => text),
          language,
        );
        side.forEach((line, index) => html.set(line, highlighted[index] ?? ''));
      }
    }
  }
  known.set(file, html);
}
