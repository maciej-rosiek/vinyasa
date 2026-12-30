import { z } from 'zod';

export type RichAttribute = string | number | boolean | number[] | null;

export interface RichMark {
  type: string;
  attrs?: Record<string, RichAttribute>;
}

export interface RichNode {
  type: string;
  attrs?: Record<string, RichAttribute>;
  content?: RichNode[];
  text?: string;
  marks?: RichMark[];
}

const attributesSchema = z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.array(z.number()), z.null()]));

export const richNodeSchema: z.ZodType<RichNode> = z.lazy(() =>
  z.object({
    type: z.string(),
    attrs: attributesSchema.optional(),
    content: z.array(richNodeSchema).optional(),
    text: z.string().optional(),
    marks: z.array(z.object({ type: z.string(), attrs: attributesSchema.optional() })).optional(),
  }),
);

export const EMPTY_DOCUMENT: RichNode = { type: 'doc', content: [] };

export function richDocument(content: RichNode[]): RichNode {
  return { type: 'doc', content };
}

export function plainDocument(text: string): RichNode {
  return richDocument(text.split('\n').map(paragraphOf));
}

export function paragraphOf(text: string): RichNode {
  return text === '' ? { type: 'paragraph' } : { type: 'paragraph', content: [{ type: 'text', text }] };
}

export function textOf(node: RichNode): string {
  if (node.type === 'text') {
    return node.text ?? '';
  }
  if (node.type === 'mention') {
    return `@${node.attrs?.label ?? ''}`;
  }
  const children = (node.content ?? []).map(textOf);
  const isInlineParent = (node.content ?? []).some(({ type }) => type === 'text' || type === 'mention');
  return children.join(isInlineParent ? '' : '\n');
}

export function isEmptyDocument(node: RichNode): boolean {
  return (
    textOf(node).trim() === '' && !containsNode(node, (candidate) => candidate.type === 'image' || candidate.type === 'horizontalRule')
  );
}

export function containsNode(node: RichNode, predicate: (candidate: RichNode) => boolean): boolean {
  return predicate(node) || (node.content ?? []).some((child) => containsNode(child, predicate));
}

export function mentionedUserIds(node: RichNode): string[] {
  const own = node.type === 'mention' && node.attrs?.kind === 'user' ? [String(node.attrs.id)] : [];
  return [...new Set([...own, ...(node.content ?? []).flatMap(mentionedUserIds)])];
}
