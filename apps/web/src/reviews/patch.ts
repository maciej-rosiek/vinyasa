import type { ChangedFile, DiffSide } from '@vinyasa/core';

export interface DiffLine {
  kind: 'context' | 'added' | 'removed';
  text: string;
  oldLine: number | null;
  newLine: number | null;
}

export interface Hunk {
  heading: string;
  lines: DiffLine[];
}

export interface LinePlace {
  line: number;
  side: DiffSide;
}

const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)$/;
const KINDS = { ' ': 'context', '+': 'added', '-': 'removed' } as const;

const parsed = new WeakMap<ChangedFile, Hunk[]>();

export function hunksOf(file: ChangedFile): Hunk[] {
  const known = parsed.get(file);
  if (known) {
    return known;
  }
  const hunks = file.patch === null ? [] : parsePatch(file.patch);
  parsed.set(file, hunks);
  return hunks;
}

export function parsePatch(patch: string): Hunk[] {
  const hunks: Hunk[] = [];
  let [oldLine, newLine] = [0, 0];
  for (const row of patch.split('\n')) {
    const start = HUNK.exec(row);
    if (start) {
      const [, oldStart, newStart, heading = ''] = start;
      [oldLine, newLine] = [Number(oldStart), Number(newStart)];
      hunks.push({ heading, lines: [] });
      continue;
    }
    const sign = row.charAt(0);
    const kind = sign === ' ' || sign === '+' || sign === '-' ? KINDS[sign] : null;
    if (kind !== null) {
      const isOld = kind !== 'added';
      const isNew = kind !== 'removed';
      hunks.at(-1)?.lines.push({ kind, text: row.slice(1), oldLine: isOld ? oldLine : null, newLine: isNew ? newLine : null });
      oldLine += Number(isOld);
      newLine += Number(isNew);
    }
  }
  return hunks;
}

export function placeOf({ kind, oldLine, newLine }: DiffLine): LinePlace {
  return kind === 'removed' ? { line: oldLine ?? 0, side: 'old' } : { line: newLine ?? 0, side: 'new' };
}

export interface SplitRow {
  left: DiffLine | null;
  right: DiffLine | null;
}

export function splitRowsOf(lines: DiffLine[]): SplitRow[] {
  const rows: SplitRow[] = [];
  let [removed, added]: [DiffLine[], DiffLine[]] = [[], []];
  const flush = () => {
    for (let index = 0; index < Math.max(removed.length, added.length); index += 1) {
      rows.push({ left: removed[index] ?? null, right: added[index] ?? null });
    }
    [removed, added] = [[], []];
  };
  for (const line of lines) {
    if (line.kind === 'removed') {
      removed.push(line);
    } else if (line.kind === 'added') {
      added.push(line);
    } else {
      flush();
      rows.push({ left: line, right: line });
    }
  }
  flush();
  return rows;
}
