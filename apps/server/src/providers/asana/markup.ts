export interface Element {
  tag: string;
  attributes: Record<string, string>;
  children: MarkupNode[];
}

export type MarkupNode = Element | string;

const TOKEN = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:\s+[\w:-]+\s*=\s*"[^"]*")*)\s*(\/?)>|([^<]+|<)/g;
const ATTRIBUTE = /([\w:-]+)\s*=\s*"([^"]*)"/g;
const VOID_TAGS = new Set(['img', 'hr', 'br']);
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };

export function parseMarkup(markup: string): Element {
  const root: Element = { tag: 'body', attributes: {}, children: [] };
  const open: Element[] = [root];
  for (const [, closing, rawTag, rawAttributes, selfClosing, text] of markup.matchAll(TOKEN)) {
    const parent = open.at(-1) ?? root;
    if (text !== undefined) {
      parent.children.push(decodeEntities(text));
      continue;
    }
    const tag = (rawTag ?? '').toLowerCase();
    if (tag === 'body') {
      continue;
    }
    if (closing === '/') {
      closeElement(open, tag);
      continue;
    }
    const element: Element = { tag, attributes: attributesOf(rawAttributes ?? ''), children: [] };
    parent.children.push(element);
    if (selfClosing !== '/' && !VOID_TAGS.has(tag)) {
      open.push(element);
    }
  }
  return root;
}

function closeElement(open: Element[], tag: string): void {
  const index = open.findLastIndex((element) => element.tag === tag);
  if (index > 0) {
    open.length = index;
  }
}

function attributesOf(source: string): Record<string, string> {
  return Object.fromEntries([...source.matchAll(ATTRIBUTE)].map(([, name, value]) => [name ?? '', decodeEntities(value ?? '')]));
}

function decodeEntities(text: string): string {
  return text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (entity, hex?: string, decimal?: string, name?: string) => {
    if (name !== undefined) {
      return ENTITIES[name] ?? entity;
    }
    const code = hex === undefined ? Number.parseInt(decimal ?? '', 10) : Number.parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
  });
}

export function escapeMarkup(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}
