import type { Editor } from '@tiptap/core';
import { BubbleMenu } from '@tiptap/react/menus';
import {
  ArrowDownToLine,
  ArrowLeftToLine,
  ArrowRightToLine,
  ArrowUpToLine,
  Ellipsis,
  TableCellsMerge,
  TableCellsSplit,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { Menu } from '../ui/menu.tsx';
import type { Anchor } from '../ui/popover.tsx';

const SIZE = 14;

type TableAction = ReturnType<typeof actionsOf>[number];

export function TableTools({ editor }: { editor: Editor }) {
  const [opened, setOpened] = useState<{ anchor: Anchor; actions: TableAction[] } | null>(null);
  return (
    <>
      <BubbleMenu
        editor={editor}
        pluginKey="tableTools"
        updateDelay={0}
        shouldShow={() => editor.isFocused && editor.isActive('table')}
        getReferencedVirtualElement={() => cellAt(editor)}
        options={{ placement: 'top-end', offset: -11, flip: false }}
      >
        <button
          type="button"
          aria-label="Change the table"
          title="Change the table"
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => {
            const bounds = event.currentTarget.getBoundingClientRect();
            setOpened({ anchor: { getBoundingClientRect: () => bounds }, actions: actionsOf(editor) });
          }}
          className="flex h-5 w-6 items-center justify-center rounded border border-line-strong bg-raised text-ink-muted hover:text-ink"
        >
          <Ellipsis size={SIZE} />
        </button>
      </BubbleMenu>
      {opened && (
        <Menu
          anchor={opened.anchor}
          placement="bottom-end"
          placeholder="Change the table..."
          options={opened.actions.map(({ run: _run, isPossible: _isPossible, ...option }) => option)}
          onChoose={(id) => opened.actions.find((action) => action.id === id)?.run()}
          onClose={() => setOpened(null)}
        />
      )}
    </>
  );
}

function cellAt(editor: Editor): Element | null {
  const { node } = editor.view.domAtPos(editor.state.selection.from);
  return (node instanceof Element ? node : node.parentElement)?.closest('td') ?? null;
}

function actionsOf(editor: Editor) {
  const chain = () => editor.chain().focus();
  return [
    { id: 'row-above', label: 'Insert row above', icon: <ArrowUpToLine size={SIZE} />, run: () => chain().addRowBefore().run() },
    { id: 'row-below', label: 'Insert row below', icon: <ArrowDownToLine size={SIZE} />, run: () => chain().addRowAfter().run() },
    { id: 'column-left', label: 'Insert column left', icon: <ArrowLeftToLine size={SIZE} />, run: () => chain().addColumnBefore().run() },
    { id: 'column-right', label: 'Insert column right', icon: <ArrowRightToLine size={SIZE} />, run: () => chain().addColumnAfter().run() },
    {
      id: 'merge',
      label: 'Merge cells',
      icon: <TableCellsMerge size={SIZE} />,
      separated: true,
      isPossible: editor.can().mergeCells(),
      run: () => chain().mergeCells().run(),
    },
    {
      id: 'split',
      label: 'Split cell',
      icon: <TableCellsSplit size={SIZE} />,
      separated: true,
      isPossible: editor.can().splitCell(),
      run: () => chain().splitCell().run(),
    },
    { id: 'delete-row', label: 'Delete row', icon: <Trash2 size={SIZE} />, separated: true, run: () => chain().deleteRow().run() },
    { id: 'delete-column', label: 'Delete column', icon: <Trash2 size={SIZE} />, run: () => chain().deleteColumn().run() },
    { id: 'delete-table', label: 'Delete table', icon: <Trash2 size={SIZE} />, run: () => chain().deleteTable().run() },
  ].filter(({ isPossible = true }) => isPossible);
}
