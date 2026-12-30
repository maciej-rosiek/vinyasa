import { Node } from '@tiptap/core';
import Mention from '@tiptap/extension-mention';
import type { MentionNodeAttrs } from '@tiptap/extension-mention';
import { Table, TableCell, TableRow } from '@tiptap/extension-table';
import type { SuggestionOptions } from '@tiptap/suggestion';
import { Placeholder } from '@tiptap/extensions';
import StarterKit from '@tiptap/starter-kit';
import { CodeBlockWithTools } from './code-block.tsx';
import { imageUrl } from './rich-text-view.tsx';
import { MIN_CELL_PX } from './table-columns.tsx';

export interface MentionItem {
  id: string;
  kind: string;
  label: string;
}

const Image = Node.create({
  name: 'image',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes: () => ({ id: { default: null }, width: { default: null }, height: { default: null } }),
  renderHTML: ({ node }) => ['img', { src: imageUrl(node.attrs.id), alt: '', 'data-image-id': node.attrs.id }],
});

const ProviderMention = Mention.extend({
  addAttributes: () => ({ id: { default: null }, kind: { default: 'user' }, label: { default: '' }, href: { default: '' } }),
  renderHTML: ({ node }) => ['span', { class: 'mention' }, `${node.attrs.kind === 'user' ? '@' : ''}${node.attrs.label}`],
  renderText: ({ node }) => `@${node.attrs.label}`,
});

const TextCell = TableCell.extend({ content: 'paragraph+', parseHTML: () => [{ tag: 'td' }, { tag: 'th' }] });
const TextRow = TableRow.extend({ content: 'tableCell+' });

export interface ExtensionOptions {
  placeholder: string;
  hasTables: boolean;
  suggestion: Omit<SuggestionOptions<MentionItem, MentionNodeAttrs>, 'editor'>;
}

export function extensionsFor({ placeholder, hasTables, suggestion }: ExtensionOptions) {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2] },
      trailingNode: false,
      codeBlock: false,
      link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
    }),
    Placeholder.configure({ placeholder }),
    CodeBlockWithTools,
    Image,
    ProviderMention.configure({ suggestion }),
    ...(hasTables ? [Table.configure({ resizable: true, cellMinWidth: MIN_CELL_PX }), TextRow, TextCell] : []),
  ];
}
