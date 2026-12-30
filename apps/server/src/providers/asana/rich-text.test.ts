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

test('a description with a table is not editable, so nothing of it gets lost', () => {
  // given
  const html = '<body>Numbers<table><tr><td>1</td><td>2</td></tr></table></body>';

  // when
  const { lossless } = readAsanaHtml(html);

  // then
  expect(lossless).toBe(false);
});
