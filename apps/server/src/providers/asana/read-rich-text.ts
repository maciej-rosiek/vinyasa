import { richDocument } from '@vinyasa/core';
import type { RichMark, RichNode } from '@vinyasa/core';
import { parseMarkup } from './markup.ts';
import type { Element, MarkupNode } from './markup.ts';

const MARKS: Record<string, string> = { strong: 'bold', b: 'bold', em: 'italic', i: 'italic', u: 'underline', s: 'strike', code: 'code' };
const CELL_ATTRIBUTES = new Set(['colspan', 'rowspan', 'width', 'data-cell-widths']);
const BLOCK_TAGS = new Set(['h1', 'h2', 'ul', 'ol', 'pre', 'blockquote', 'hr', 'img', 'table', 'object']);

interface Reading {
  lossless: boolean;
}

export function readAsanaHtml(html: string): { body: RichNode; lossless: boolean } {
  const reading: Reading = { lossless: true };
  const body = richDocument(blocksOf(parseMarkup(html).children, reading));
  return { body, lossless: reading.lossless };
}

function blocksOf(nodes: MarkupNode[], reading: Reading): RichNode[] {
  const blocks: RichNode[] = [];
  let run: RichNode[] = [];
  const endRun = () => {
    blocks.push(...paragraphsOf(run));
    run = [];
  };
  for (const node of nodes) {
    if (typeof node !== 'string' && isBlock(node)) {
      endRun();
      blocks.push(...blockOf(node, reading));
    } else {
      run.push(...inlineOf(node, [], reading));
    }
  }
  endRun();
  return blocks;
}

function isBlock(element: Element): boolean {
  return BLOCK_TAGS.has(element.tag) || isMultilineCode(element);
}

function isMultilineCode(element: Element): boolean {
  return element.tag === 'code' && plainText(element).trim().includes('\n');
}

function blockOf(element: Element, reading: Reading): RichNode[] {
  switch (element.tag) {
    case 'h1':
    case 'h2':
      return [withContent({ type: 'heading', attrs: { level: element.tag === 'h1' ? 1 : 2 } }, inlineChildren(element, reading))];
    case 'ul':
    case 'ol':
      return [listOf(element, reading)];
    case 'pre':
    case 'code':
      return [codeBlockOf(element)];
    case 'blockquote':
      return [{ type: 'blockquote', content: orEmptyParagraph(blocksOf(element.children, reading)) }];
    case 'hr':
      return [{ type: 'horizontalRule' }];
    case 'img':
      return [imageOf(element)];
    case 'table':
      return [tableOf(element, reading)];
    default:
      reading.lossless = false;
      return blocksOf(element.children, reading);
  }
}

function listOf(element: Element, reading: Reading): RichNode {
  const items = element.children.filter((child): child is Element => typeof child !== 'string');
  return {
    type: element.tag === 'ol' ? 'orderedList' : 'bulletList',
    content: items.flatMap((item) => (item.tag === 'li' ? [listItemOf(item, reading)] : nestedListItem(item, reading))),
  };
}

function nestedListItem(element: Element, reading: Reading): RichNode[] {
  return element.tag === 'ul' || element.tag === 'ol'
    ? [{ type: 'listItem', content: [{ type: 'paragraph' }, listOf(element, reading)] }]
    : [];
}

function listItemOf(item: Element, reading: Reading): RichNode {
  const inline: RichNode[] = [];
  const nested: RichNode[] = [];
  for (const child of item.children) {
    if (typeof child !== 'string' && (child.tag === 'ul' || child.tag === 'ol')) {
      nested.push(listOf(child, reading));
    } else {
      inline.push(...inlineOf(child, [], reading));
    }
  }
  return { type: 'listItem', content: [withContent({ type: 'paragraph' }, withHardBreaks(inline)), ...nested] };
}

function codeBlockOf(element: Element): RichNode {
  const text = plainText(element).replace(/^\n|\n$/g, '');
  return withContent(
    { type: 'codeBlock', attrs: { language: element.attributes['data-language'] ?? null } },
    text === '' ? [] : [{ type: 'text', text }],
  );
}

function imageOf({ attributes }: Element): RichNode {
  return {
    type: 'image',
    attrs: {
      id: attributes['data-asana-gid'] ?? null,
      width: numberOf(attributes['data-src-width']),
      height: numberOf(attributes['data-src-height']),
    },
  };
}

function tableOf(element: Element, reading: Reading): RichNode {
  const rows = descendants(element, 'tr').map((row): RichNode => ({
    type: 'tableRow',
    content: descendants(row, 'td').map((cell) => cellOf(cell, reading)),
  }));
  if (!hasOnly(element, 'tr') || !descendants(element, 'tr').every((row) => hasOnly(row, 'td'))) {
    reading.lossless = false;
  }
  return { type: 'table', content: rows };
}

function cellOf({ attributes, children }: Element, reading: Reading): RichNode {
  const colspan = numberOf(attributes.colspan) ?? 1;
  const widths = attributes['data-cell-widths']?.split(',').map(Number) ?? null;
  const colwidth = widths?.length === colspan && widths.every((width) => Number.isInteger(width) && width > 0) ? widths : null;
  const content = orEmptyParagraph(blocksOf(children, reading));
  const isKnown = Object.keys(attributes).every((name) => CELL_ATTRIBUTES.has(name)) && content.every(({ type }) => type === 'paragraph');
  if (!isKnown || (widths !== null && colwidth === null)) {
    reading.lossless = false;
  }
  return { type: 'tableCell', attrs: { colspan, rowspan: numberOf(attributes.rowspan) ?? 1, colwidth }, content };
}

function hasOnly({ attributes, children }: Element, tag: string): boolean {
  const elements = children.filter((child) => typeof child !== 'string' || child.trim() !== '');
  return (
    Object.keys(attributes).length === 0 && elements.length > 0 && elements.every((child) => typeof child !== 'string' && child.tag === tag)
  );
}

function descendants(element: Element, tag: string): Element[] {
  return element.children.flatMap((child) => {
    if (typeof child === 'string') {
      return [];
    }
    return child.tag === tag ? [child] : descendants(child, tag);
  });
}

function inlineChildren(element: Element, reading: Reading): RichNode[] {
  return withHardBreaks(element.children.flatMap((child) => inlineOf(child, [], reading)));
}

function inlineOf(node: MarkupNode, marks: RichMark[], reading: Reading): RichNode[] {
  if (typeof node === 'string') {
    return node === '' ? [] : [marks.length > 0 ? { type: 'text', text: node, marks } : { type: 'text', text: node }];
  }
  if (node.tag === 'br') {
    return [{ type: 'text', text: '\n' }];
  }
  if (node.tag === 'a') {
    return linkOf(node, marks, reading);
  }
  const mark = MARKS[node.tag];
  if (mark === undefined) {
    reading.lossless = false;
  }
  const inner = mark === undefined || marks.some(({ type }) => type === mark) ? marks : [...marks, { type: mark }];
  return node.children.flatMap((child) => inlineOf(child, inner, reading));
}

function linkOf(node: Element, marks: RichMark[], reading: Reading): RichNode[] {
  const { href = '', 'data-asana-gid': id, 'data-asana-type': kind, 'data-asana-dynamic': dynamic } = node.attributes;
  if (id !== undefined && kind !== undefined && dynamic !== 'false') {
    return [{ type: 'mention', attrs: { id, kind, label: plainText(node).replace(/^@/, ''), href } }];
  }
  const link: RichMark = { type: 'link', attrs: { href } };
  return node.children.flatMap((child) => inlineOf(child, [...marks, link], reading));
}

function paragraphsOf(run: RichNode[]): RichNode[] {
  if (run.length === 0) {
    return [];
  }
  const lines: RichNode[][] = [[]];
  for (const node of run) {
    if (node.type !== 'text') {
      lines.at(-1)?.push(node);
      continue;
    }
    (node.text ?? '').split('\n').forEach((text, index) => {
      if (index > 0) {
        lines.push([]);
      }
      if (text !== '') {
        lines.at(-1)?.push({ ...node, text });
      }
    });
  }
  if (lines.length > 1 && lines.at(-1)?.length === 0) {
    lines.pop();
  }
  return lines.map((line) => withContent({ type: 'paragraph' }, line));
}

function withHardBreaks(inline: RichNode[]): RichNode[] {
  const lines = paragraphsOf(inline).map(({ content }) => content ?? []);
  return lines.flatMap((line, index) => (index === 0 ? line : [{ type: 'hardBreak' }, ...line]));
}

function withContent(node: RichNode, content: RichNode[]): RichNode {
  return content.length === 0 ? node : { ...node, content };
}

function orEmptyParagraph(blocks: RichNode[]): RichNode[] {
  return blocks.length === 0 ? [{ type: 'paragraph' }] : blocks;
}

function plainText(node: MarkupNode): string {
  return typeof node === 'string' ? node : node.children.map(plainText).join('');
}

function numberOf(value: string | undefined): number | null {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isNaN(parsed) ? null : parsed;
}
