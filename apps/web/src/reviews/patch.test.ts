import { expect, test } from 'vite-plus/test';
import { parsePatch, placeOf, splitRowsOf } from './patch.ts';

test('a patch gives lines with their numbers on both sides, and pairs for the split view', () => {
  // given
  const patch =
    '@@ -3,4 +3,3 @@ function draw() {\n const map = 1;\n-const old = 2;\n-const gone = 3;\n+const next = 2;\n return map;\n\\ No newline at end of file';

  // when
  const [hunk] = parsePatch(patch);
  const lines = hunk?.lines ?? [];

  // then
  expect(hunk?.heading).toBe('function draw() {');
  expect(lines.map(({ oldLine, newLine }) => [oldLine, newLine])).toEqual([
    [3, 3],
    [4, null],
    [5, null],
    [null, 4],
    [6, 5],
  ]);
  expect(lines.map(placeOf).map(({ line, side }) => `${side} ${line}`)).toEqual(['new 3', 'old 4', 'old 5', 'new 4', 'new 5']);
  expect(splitRowsOf(lines).map(({ left, right }) => [left?.text ?? null, right?.text ?? null])).toEqual([
    ['const map = 1;', 'const map = 1;'],
    ['const old = 2;', 'const next = 2;'],
    ['const gone = 3;', null],
    ['return map;', 'return map;'],
  ]);
});
