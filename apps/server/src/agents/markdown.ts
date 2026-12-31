import { containsNode, richDocument } from '@vinyasa/core';
import type { RichMark, RichNode } from '@vinyasa/core';
import { lexer } from 'marked';
import type { Token, Tokens } from 'marked';

const MENTION = /^mention:(\w+):(\S+)$/;
const ATTACHMENT = /^attachment:(\S+)$/;
const WRAPPERS: Record<string, [string, string]> = {
  bold: ['**', '**'],
  italic: ['*', '*'],
  strike: ['~~', '~~'],
  underline: ['<u>', '</u>'],
};

export function fromMarkdown(markdown: string): RichNode {
  return richDocument(blocksOf(lexer(markdown, { gfm: true, breaks: true })));
}

export function toMarkdown(document: RichNode): string {
  return blocksToMarkdown(document.content ?? []).trim();
}

export function survivesMarkdown(document: RichNode): boolean {
  return !containsNode(
    document,
    ({ type, attrs }) => type === 'tableCell' && (Number(attrs?.colspan ?? 1) > 1 || Number(attrs?.rowspan ?? 1) > 1),
  );
}

function isToken<Type extends Tokens.Generic['type']>(token: Token, type: Type): token is Extract<Token, { type: Type }> {
  return token.type === type;
}

function blocksOf(tokens: Token[]): RichNode[] {
  return tokens.flatMap((token): RichNode[] => {
    if (isToken(token, 'space') || isToken(token, 'def')) {
      return [];
    }
    if (isToken(token, 'heading')) {
      return [withContent({ type: 'heading', attrs: { level: token.depth === 1 ? 1 : 2 } }, inlineOf(token.tokens ?? []))];
    }
    if (isToken(token, 'code')) {
      const language = token.lang ? token.lang : null;
      return [withContent({ type: 'codeBlock', attrs: { language } }, token.text === '' ? [] : [{ type: 'text', text: token.text }])];
    }
    if (isToken(token, 'blockquote')) {
      return [{ type: 'blockquote', content: orParagraph(blocksOf(token.tokens ?? [])) }];
    }
    if (isToken(token, 'hr')) {
      return [{ type: 'horizontalRule' }];
    }
    if (isToken(token, 'list')) {
      return [listOf(token)];
    }
    if (isToken(token, 'table')) {
      return [tableOf(token)];
    }
    const inline = 'tokens' in token && token.tokens ? inlineOf(token.tokens) : textNodes(token.raw.trim(), []);
    return paragraphsOf(inline);
  });
}

function paragraphsOf(inline: RichNode[]): RichNode[] {
  const images = inline.filter(({ type }) => type === 'image');
  const rest = inline.filter(({ type }) => type !== 'image');
  return [...(rest.length > 0 || images.length === 0 ? [withContent({ type: 'paragraph' }, rest)] : []), ...images];
}

function listOf({ ordered, items }: Tokens.List): RichNode {
  return {
    type: ordered ? 'orderedList' : 'bulletList',
    content: items.map(({ tokens, task, checked }) => {
      const blocks = orParagraph(blocksOf(tokens.filter(({ type }) => type !== 'checkbox')));
      const [first, ...others] = blocks;
      const isChecklist = task && first?.type === 'paragraph';
      const mark: RichNode = { type: 'text', text: checked ? '[x] ' : '[ ] ' };
      return { type: 'listItem', content: isChecklist ? [{ ...first, content: [mark, ...(first.content ?? [])] }, ...others] : blocks };
    }),
  };
}

function tableOf({ header, rows }: Tokens.Table): RichNode {
  const cell = ({ tokens }: Tokens.TableCell): RichNode => ({
    type: 'tableCell',
    attrs: { colspan: 1, rowspan: 1, colwidth: null },
    content: [withContent({ type: 'paragraph' }, inlineOf(tokens))],
  });
  return { type: 'table', content: [header, ...rows].map((cells) => ({ type: 'tableRow', content: cells.map(cell) })) };
}

function inlineOf(tokens: Token[], marks: RichMark[] = []): RichNode[] {
  let isUnderlined = false;
  return tokens.flatMap((token): RichNode[] => {
    const own: RichMark[] = isUnderlined ? [...marks, { type: 'underline' }] : marks;
    if (isToken(token, 'strong')) {
      return inlineOf(token.tokens ?? [], [...own, { type: 'bold' }]);
    }
    if (isToken(token, 'em')) {
      return inlineOf(token.tokens ?? [], [...own, { type: 'italic' }]);
    }
    if (isToken(token, 'del')) {
      return inlineOf(token.tokens ?? [], [...own, { type: 'strike' }]);
    }
    if (isToken(token, 'codespan')) {
      return textNodes(token.text, [...own, { type: 'code' }]);
    }
    if (isToken(token, 'br')) {
      return [{ type: 'hardBreak' }];
    }
    if (isToken(token, 'link')) {
      const [, kind, id] = MENTION.exec(token.href) ?? [];
      return kind !== undefined && id !== undefined
        ? [{ type: 'mention', attrs: { id, kind, label: token.text.replace(/^@/, ''), href: null } }]
        : inlineOf(token.tokens ?? [], [...own, { type: 'link', attrs: { href: token.href } }]);
    }
    if (isToken(token, 'image')) {
      const [, id] = ATTACHMENT.exec(token.href) ?? [];
      return id === undefined
        ? textNodes(token.text || token.href, [...own, { type: 'link', attrs: { href: token.href } }])
        : [{ type: 'image', attrs: { id } }];
    }
    if (isToken(token, 'html') && /^<\/?u>$/i.test(token.raw)) {
      isUnderlined = !token.raw.startsWith('</');
      return [];
    }
    if ('tokens' in token && token.tokens) {
      return inlineOf(token.tokens, own);
    }
    return textNodes('text' in token && typeof token.text === 'string' ? token.text : token.raw, own);
  });
}

function textNodes(text: string, marks: RichMark[]): RichNode[] {
  if (text === '') {
    return [];
  }
  return [marks.length === 0 ? { type: 'text', text } : { type: 'text', text, marks }];
}

function withContent(node: RichNode, content: RichNode[]): RichNode {
  return content.length === 0 ? node : { ...node, content };
}

function orParagraph(blocks: RichNode[]): RichNode[] {
  return blocks.length === 0 ? [{ type: 'paragraph' }] : blocks;
}

function blocksToMarkdown(nodes: RichNode[]): string {
  return nodes
    .map(blockToMarkdown)
    .filter((block) => block !== '')
    .join('\n\n');
}

function blockToMarkdown(node: RichNode): string {
  const content = node.content ?? [];
  switch (node.type) {
    case 'paragraph':
      return inlineToMarkdown(content).replace(/^(#{1,6}\s|>|[-+]\s|\d+(?=[.)]\s))/, (start) =>
        /^\d/.test(start) ? `${start}\\` : `\\${start}`,
      );
    case 'heading':
      return `${node.attrs?.level === 1 ? '#' : '##'} ${inlineToMarkdown(content)}`;
    case 'bulletList':
      return content.map((item) => itemToMarkdown(item, '- ')).join('\n');
    case 'orderedList':
      return content.map((item, index) => itemToMarkdown(item, `${index + 1}. `)).join('\n');
    case 'codeBlock': {
      const text = content.map((child) => child.text ?? '').join('');
      const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map(([run]) => run.length));
      const fence = '`'.repeat(longest + 1);
      return `${fence}${node.attrs?.language ?? ''}\n${text}\n${fence}`;
    }
    case 'blockquote':
      return indented(blocksToMarkdown(content), '> ', '> ');
    case 'horizontalRule':
      return '---';
    case 'image':
      return `![image](attachment:${node.attrs?.id ?? ''})`;
    case 'table':
      return tableToMarkdown(content);
    default:
      return blocksToMarkdown(content);
  }
}

function itemToMarkdown({ content }: RichNode, marker: string): string {
  const isList = ({ type }: RichNode) => type === 'bulletList' || type === 'orderedList';
  const text = (content ?? []).map((child) => (isList(child) ? `\n${blockToMarkdown(child)}` : `\n\n${blockToMarkdown(child)}`)).join('');
  return indented(text.trim().replace(/^\\?\[([ x])\\?\] /, '[$1] '), marker, ' '.repeat(marker.length));
}

function indented(text: string, first: string, others: string): string {
  return text
    .split('\n')
    .map((line, index) => (line === '' && index > 0 ? others.trimEnd() : `${index === 0 ? first : others}${line}`))
    .join('\n');
}

function tableToMarkdown(rows: RichNode[]): string {
  const lines = rows.map(({ content }) => {
    const cells = (content ?? []).map((cell) =>
      (cell.content ?? [])
        .map((line) => inlineToMarkdown(line.content ?? []))
        .join(' ')
        .replaceAll('\\\n', ' ')
        .replaceAll('|', '\\|'),
    );
    return { line: `| ${cells.join(' | ')} |`, width: cells.length };
  });
  const [head, ...body] = lines;
  return head ? [head.line, `|${' --- |'.repeat(head.width)}`, ...body.map(({ line }) => line)].join('\n') : '';
}

function inlineToMarkdown(nodes: RichNode[]): string {
  return nodes
    .map((node) => {
      switch (node.type) {
        case 'text':
          return textToMarkdown(node);
        case 'hardBreak':
          return '\\\n';
        case 'mention':
          return `[@${escaped(String(node.attrs?.label ?? ''))}](mention:${node.attrs?.kind ?? 'user'}:${node.attrs?.id ?? ''})`;
        case 'image':
          return blockToMarkdown(node);
        default:
          return inlineToMarkdown(node.content ?? []);
      }
    })
    .join('');
}

function textToMarkdown({ text = '', marks = [] }: RichNode): string {
  const [, before = '', inner = '', after = ''] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text) ?? [];
  if (inner === '') {
    return text;
  }
  const isCode = marks.some(({ type }) => type === 'code');
  const wrapped = marks.reduceRight(
    (output, { type, attrs }) => {
      if (type === 'link') {
        return `[${output}](<${String(attrs?.href ?? '')}>)`;
      }
      const [start, end] = WRAPPERS[type] ?? ['', ''];
      return `${start}${output}${end}`;
    },
    isCode ? `\`${inner}\`` : escaped(inner),
  );
  return `${before}${wrapped}${after}`;
}

function escaped(text: string): string {
  return text.replace(/[\\`*[\]<~]|(?<!\w)_|_(?!\w)/g, (character) => `\\${character}`);
}
