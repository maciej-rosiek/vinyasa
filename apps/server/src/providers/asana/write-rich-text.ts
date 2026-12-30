import type { RichAttribute, RichMark, RichNode } from '@vinyasa/core';
import { escapeMarkup } from './markup.ts';

const MARK_TAGS: Record<string, string> = { bold: 'strong', italic: 'em', underline: 'u', strike: 's', code: 'code' };

export function writeAsanaHtml(document: RichNode): string {
  return `<body>${blocks(document.content ?? [])}</body>`;
}

export function writeAsanaCommentHtml(document: RichNode): string {
  return writeAsanaHtml({ ...document, content: (document.content ?? []).flatMap(asCommentBlock) });
}

function asCommentBlock(node: RichNode): RichNode[] {
  if (node.type === 'heading') {
    return [{ type: 'paragraph', content: (node.content ?? []).map((child) => ({ ...child, marks: [{ type: 'bold' }] })) }];
  }
  return node.type === 'image' || node.type === 'horizontalRule' ? [] : [node];
}

function blocks(nodes: RichNode[]): string {
  let output = '';
  let paragraphs: string[] = [];
  const endRun = () => {
    output += paragraphs.join('\n') + (paragraphs.at(-1) === '' ? '\n' : '');
    paragraphs = [];
  };
  for (const node of nodes) {
    if (node.type === 'paragraph') {
      paragraphs.push(inline(node.content));
    } else {
      endRun();
      output += block(node);
    }
  }
  endRun();
  return output;
}

function block(node: RichNode): string {
  switch (node.type) {
    case 'heading': {
      const tag = node.attrs?.level === 1 ? 'h1' : 'h2';
      return `<${tag}>${inline(node.content)}</${tag}>`;
    }
    case 'bulletList':
      return `<ul>${(node.content ?? []).map(listItem).join('')}</ul>`;
    case 'orderedList':
      return `<ol>${(node.content ?? []).map(listItem).join('')}</ol>`;
    case 'codeBlock': {
      const language = node.attrs?.language;
      const attribute = typeof language === 'string' && language !== '' ? ` data-language="${escapeMarkup(language)}"` : '';
      return `<pre${attribute}>${escapeMarkup((node.content ?? []).map(({ text }) => text ?? '').join(''))}</pre>`;
    }
    case 'blockquote':
      return `<blockquote>${blocks(node.content ?? [])}</blockquote>`;
    case 'horizontalRule':
      return '<hr/>';
    case 'image':
      return node.attrs?.id ? `<img data-asana-gid="${escapeMarkup(String(node.attrs.id))}"/>` : '';
    case 'table':
      return `<table>${(node.content ?? []).map(tableRow).join('')}</table>`;
    default:
      return blocks(node.content ?? []);
  }
}

function tableRow({ content }: RichNode): string {
  return `<tr>${(content ?? []).map(tableCell).join('')}</tr>`;
}

function tableCell({ attrs, content }: RichNode): string {
  const { colspan, rowspan, colwidth } = attrs ?? {};
  const span = (name: string, value: RichAttribute | undefined) => (typeof value === 'number' && value > 1 ? ` ${name}="${value}"` : '');
  const hasWidths = Array.isArray(colwidth) && colwidth.length === (colspan ?? 1) && colwidth.every((width) => width > 0);
  const widths = hasWidths ? ` data-cell-widths="${colwidth.map(Math.round).join(',')}"` : '';
  return `<td${span('colspan', colspan)}${span('rowspan', rowspan)}${widths}>${(content ?? []).map((line) => inline(line.content)).join('\n')}</td>`;
}

function listItem(item: RichNode): string {
  const lines: string[] = [];
  let nested = '';
  for (const child of item.content ?? []) {
    if (child.type === 'bulletList' || child.type === 'orderedList') {
      nested += block(child);
    } else {
      lines.push(inline(child.content));
    }
  }
  return `<li>${lines.join('\n')}${nested}</li>`;
}

function inline(nodes: RichNode[] | undefined): string {
  return (nodes ?? []).map(inlineNode).join('');
}

function inlineNode(node: RichNode): string {
  switch (node.type) {
    case 'text':
      return (node.marks ?? []).reduceRight(withMark, escapeMarkup(node.text ?? ''));
    case 'hardBreak':
      return '\n';
    case 'mention':
      return `<a data-asana-gid="${escapeMarkup(String(node.attrs?.id ?? ''))}"/>`;
    default:
      return inline(node.content);
  }
}

function withMark(markup: string, mark: RichMark): string {
  if (mark.type === 'link') {
    return `<a href="${escapeMarkup(String(mark.attrs?.href ?? ''))}">${markup}</a>`;
  }
  const tag = MARK_TAGS[mark.type];
  return tag === undefined ? markup : `<${tag}>${markup}</${tag}>`;
}
