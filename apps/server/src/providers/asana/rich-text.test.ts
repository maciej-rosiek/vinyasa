import { expect, test } from 'vite-plus/test';
import { readAsanaHtml } from './read-rich-text.ts';
import { writeAsanaHtml } from './write-rich-text.ts';

const DOCUMENT = [
  '<body><h1>Plan</h1>First line',
  '<strong>Bold</strong>, <em>italic</em>, <u>under</u>, <s>gone</s> and <code>code</code> with a <a href="https://example.com/?a=1&amp;b=2">link</a>',
  '',
  'Last line<ul><li>One<ul><li>Nested</li></ul></li><li>Two</li></ul><ol><li>First</li></ol>',
  '<blockquote>Quoted</blockquote><pre>const a = 1 &lt; 2;\nrun(a);</pre><hr/></body>',
].join('\n');

test('a description survives the way into the editor and back', () => {
  // given
  const { body, lossless } = readAsanaHtml(DOCUMENT);

  // when
  const written = writeAsanaHtml(body);

  // then
  expect(lossless).toBe(true);
  expect(readAsanaHtml(written)).toEqual({ body, lossless: true });
  expect(written).toContain('<ul><li>One<ul><li>Nested</li></ul></li><li>Two</li></ul>');
  expect(written).toContain('<a href="https://example.com/?a=1&amp;b=2">link</a>');
});

test('a table keeps its merged cells and widths on the way into the editor and back', () => {
  // given
  const html = [
    '<body>Numbers<table><tr><td colspan="2" width="300" data-cell-widths="100,200">Both\n<strong>columns</strong></td></tr>',
    '<tr><td width="100" data-cell-widths="100">Left</td><td width="200" data-cell-widths="200"></td></tr></table>After</body>',
  ].join('');

  // when
  const { body, lossless } = readAsanaHtml(html);

  // then
  expect(lossless).toBe(true);
  expect(writeAsanaHtml(body)).toBe(html.replaceAll(/ width="\d+"/g, ''));
});

test('a table with something unknown is not editable, so nothing of it gets lost', () => {
  // given
  const tables = [
    '<table><tr><td data-color="red">1</td></tr></table>',
    '<table><tr><td><ul><li>1</li></ul></td></tr></table>',
    '<table><tr><td colspan="2" data-cell-widths="100">1</td></tr></table>',
  ];

  // when
  const results = tables.map((table) => readAsanaHtml(`<body>${table}</body>`).lossless);

  // then
  expect(results).toEqual([false, false, false]);
});
