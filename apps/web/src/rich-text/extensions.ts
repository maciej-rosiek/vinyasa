import { Node } from '@tiptap/core';
import Mention from '@tiptap/extension-mention';
import type { MentionNodeAttrs } from '@tiptap/extension-mention';
import type { SuggestionOptions } from '@tiptap/suggestion';
import { Placeholder } from '@tiptap/extensions';
import StarterKit from '@tiptap/starter-kit';
import { CodeBlockWithTools } from './code-block.tsx';
import { imageUrl } from './rich-text-view.tsx';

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

export function extensionsFor(placeholder: string, suggestion: Omit<SuggestionOptions<MentionItem, MentionNodeAttrs>, 'editor'>) {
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
  ];
}
