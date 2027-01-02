import type { Editor } from '@tiptap/core';
import { EditorContent, useEditor } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import type { MentionNodeAttrs } from '@tiptap/extension-mention';
import type { SuggestionKeyDownProps, SuggestionProps } from '@tiptap/suggestion';
import { richNodeSchema } from '@vinyasa/core';
import type { RichNode } from '@vinyasa/core';
import { byName, matches } from '@vinyasa/lists';
import { Bold, Code, Italic, List, ListOrdered, Quote, Strikethrough, Table2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useStore } from '../replica/index.ts';
import { Avatar } from '../ui/avatar.tsx';
import { Popover } from '../ui/popover.tsx';
import { useLatest } from '../ui/use-latest.ts';
import { extensionsFor } from './extensions.ts';
import type { MentionItem } from './extensions.ts';
import { TableTools } from './table-tools.tsx';

const MAX_SUGGESTIONS = 8;

export interface RichTextEditorProps {
  body: RichNode;
  label: string;
  workspace: string | undefined;
  placeholder?: string;
  autoFocus?: boolean;
  hasTables?: boolean;
  onChange(body: RichNode): void;
  onBlur?(): void;
  onSubmit?(): void;
  onFiles?(files: File[]): void;
}

export default function RichTextEditor(props: RichTextEditorProps) {
  const { body, label, workspace, placeholder = '', autoFocus = false, hasTables = false } = props;
  const store = useStore();
  const [suggestion, setSuggestion] = useState<SuggestionProps<MentionItem, MentionNodeAttrs> | null>(null);
  const suggestionKey = useRef<((event: KeyboardEvent) => boolean) | null>(null);
  const onChange = useLatest((next: RichNode) => props.onChange(next));
  const onBlur = useLatest(() => props.onBlur?.());
  const onSubmit = useLatest(() => props.onSubmit?.());
  const onFiles = useLatest((files: File[]) => props.onFiles?.(files));
  const shown = useRef(JSON.stringify(body));

  const extensions = useMemo(
    () =>
      extensionsFor({
        placeholder,
        hasTables,
        suggestion: {
          items: ({ query }) =>
            (workspace === undefined ? store.all('user') : store.allIn(workspace, 'user'))
              .filter(({ name }) => matches(name, query))
              .toSorted(byName)
              .slice(0, MAX_SUGGESTIONS)
              .map(({ id, name }) => ({ id, kind: 'user', label: name })),
          render: () => ({
            onStart: setSuggestion,
            onUpdate: setSuggestion,
            onKeyDown: ({ event }: SuggestionKeyDownProps) => suggestionKey.current?.(event) ?? false,
            onExit: () => setSuggestion(null),
          }),
        },
      }),
    [store, workspace, placeholder, hasTables],
  );

  const editor = useEditor({
    extensions,
    content: withParagraph(body),
    autofocus: autoFocus ? 'end' : false,
    onUpdate: ({ editor: updated }) => {
      const next = richNodeSchema.parse(updated.getJSON());
      shown.current = JSON.stringify(next);
      onChange(next);
    },
    onBlur: () => onBlur(),
    editorProps: {
      attributes: { class: 'rich-text min-h-6', role: 'textbox', 'aria-label': label, 'aria-multiline': 'true' },
      handleKeyDown: (_view, event) => {
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          onSubmit();
          return true;
        }
        return false;
      },
      handlePaste: (_view, event) => takeFiles(event.clipboardData, onFiles),
      handleDrop: (_view, event) => takeFiles(event.dataTransfer, onFiles),
    },
  });

  useEffect(() => {
    const next = JSON.stringify(body);
    if (next !== shown.current && !editor.isFocused) {
      shown.current = next;
      editor.commands.setContent(withParagraph(body), { emitUpdate: false });
    }
  }, [body, editor]);

  return (
    <>
      <EditorContent editor={editor} />
      <BubbleMenu editor={editor} className="flex rounded-lg bg-raised p-1 shadow-popover">
        <Formatting editor={editor} hasTables={hasTables} />
      </BubbleMenu>
      {hasTables && <TableTools editor={editor} />}
      {suggestion && <Suggestions {...suggestion} keyHandler={suggestionKey} />}
    </>
  );
}

function withParagraph(body: RichNode): RichNode {
  return (body.content ?? []).length === 0 ? { type: 'doc', content: [{ type: 'paragraph' }] } : body;
}

function takeFiles(transfer: DataTransfer | null, onFiles: (files: File[]) => void): boolean {
  const files = [...(transfer?.files ?? [])];
  if (files.length === 0) {
    return false;
  }
  onFiles(files);
  return true;
}

function Formatting({ editor, hasTables }: { editor: Editor; hasTables: boolean }) {
  const button = (label: string, icon: ReactNode, name: string, toggle: () => void) => (
    <button
      key={name}
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={editor.isActive(name)}
      onMouseDown={(event) => event.preventDefault()}
      onClick={toggle}
      className="flex size-7 items-center justify-center rounded text-ink-muted hover:bg-active aria-pressed:text-accent"
    >
      {icon}
    </button>
  );
  const chain = () => editor.chain().focus();
  return (
    <>
      {button('Bold', <Bold size={14} />, 'bold', () => chain().toggleBold().run())}
      {button('Italic', <Italic size={14} />, 'italic', () => chain().toggleItalic().run())}
      {button('Strikethrough', <Strikethrough size={14} />, 'strike', () => chain().toggleStrike().run())}
      {button('Code', <Code size={14} />, 'code', () => chain().toggleCode().run())}
      {button('Bulleted list', <List size={14} />, 'bulletList', () => chain().toggleBulletList().run())}
      {button('Numbered list', <ListOrdered size={14} />, 'orderedList', () => chain().toggleOrderedList().run())}
      {button('Quote', <Quote size={14} />, 'blockquote', () => chain().toggleBlockquote().run())}
      {hasTables &&
        !editor.isActive('table') &&
        button('Insert table', <Table2 size={14} />, 'table', () =>
          chain().setTextSelection(editor.state.selection.to).insertTable({ rows: 3, cols: 3, withHeaderRow: false }).run(),
        )}
    </>
  );
}

interface SuggestionsProps extends SuggestionProps<MentionItem, MentionNodeAttrs> {
  keyHandler: { current: ((event: KeyboardEvent) => boolean) | null };
}

function Suggestions({ items, command, clientRect, keyHandler }: SuggestionsProps) {
  const store = useStore();
  const [index, setIndex] = useState(0);
  const anchor = useMemo(() => ({ getBoundingClientRect: () => clientRect?.() ?? new DOMRect() }), [clientRect]);
  useEffect(() => setIndex(0), [items]);
  useEffect(() => {
    keyHandler.current = (event) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        setIndex((current) => (current + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % Math.max(1, items.length));
        return true;
      }
      const item = items[index];
      if ((event.key === 'Enter' || event.key === 'Tab') && item) {
        command(item);
        return true;
      }
      return false;
    };
    return () => {
      keyHandler.current = null;
    };
  }, [items, index, command, keyHandler]);
  if (items.length === 0) {
    return null;
  }
  return (
    <Popover isPassive anchor={anchor} onClose={() => {}} className="w-56 p-1">
      {items.map((item, position) => (
        <button
          key={item.id}
          type="button"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => command(item)}
          onPointerMove={() => setIndex(position)}
          className={`flex h-8 w-full items-center gap-2 rounded-md px-2 text-left ${position === index ? 'bg-active' : ''}`}
        >
          <Avatar user={store.get('user', item.id)} />
          <span className="truncate">{item.label}</span>
        </button>
      ))}
    </Popover>
  );
}
