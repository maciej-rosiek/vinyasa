import { Dialog } from '../ui/dialog.tsx';
import { SharedValue, useSharedValue } from '../ui/keyed-state.ts';
import { Key } from '../ui/menu.tsx';

export const helpIsOpen = new SharedValue(false);

const SHORTCUTS: [string, [string, string][]][] = [
  [
    'Anywhere',
    [
      ['Ctrl K', 'Search and commands'],
      ['C', 'New issue'],
      ['G then I', 'Go to the inbox'],
      ['G then M', 'Go to my issues'],
      ['G then R', 'Go to reviews'],
      ['G then P', 'Go to projects'],
      ['G then A', 'Go to all issues'],
      ['[', 'Show or hide the sidebar'],
      ['Ctrl Z', 'Undo'],
    ],
  ],
  [
    'Lists',
    [
      ['J / K', 'Move down and up'],
      ['Enter', 'Open the issue'],
      ['→ / ←', 'Show or hide the sub-issues'],
      ['Shift → / ←', 'Expand or collapse everything'],
      ['X', 'Select the issue'],
      ['Shift J / K', 'Select more'],
      ['Ctrl A', 'Select all'],
      ['Alt ↑ / ↓', 'Move up or down'],
      ['Alt Shift ↑ / ↓', 'Move to the top or the bottom'],
      ['Esc', 'Clear the selection, or go back'],
      ['Ctrl F', 'Search in the list'],
      ['F', 'Filter'],
      ['Shift V', 'Display options'],
      ['Shift F', 'Add the project to the favorites'],
      ['Ctrl Shift B', 'Switch between list and board'],
    ],
  ],
  [
    'Pull requests',
    [
      ['1 / 2', 'Overview or changes'],
      ['J / K', 'Next and previous file'],
      ['V', 'Mark the file as viewed'],
      ['Esc', 'Go back'],
    ],
  ],
  [
    'Issues',
    [
      ['S', 'Status, or the section of a project with a status field'],
      ['Shift S', 'Status field of the project'],
      ['P', 'Priority'],
      ['A', 'Assignee'],
      ['I', 'Assign to me'],
      ['L', 'Labels'],
      ['Shift P', 'Projects'],
      ['Shift D', 'Due date'],
      ['Shift E', 'Estimate'],
      ['O', 'Open in the task tracker'],
      ['Delete', 'Delete'],
    ],
  ],
];

export function HelpHost() {
  const isOpen = useSharedValue(helpIsOpen);
  if (!isOpen) {
    return null;
  }
  return (
    <Dialog label="Keyboard shortcuts" onClose={() => helpIsOpen.set(false)} hasCloseButton className="w-[68rem]">
      <div className="grid gap-8 overflow-y-auto p-6 md:grid-cols-3 lg:grid-cols-4">
        {SHORTCUTS.map(([title, entries]) => (
          <section key={title}>
            <h2 className="mb-3 font-semibold">{title}</h2>
            <dl className="flex flex-col gap-2">
              {entries.map(([keys, meaning]) => (
                <div key={keys} className="flex items-center justify-between gap-3">
                  <dt className="text-ink-muted">{meaning}</dt>
                  <dd>
                    <Key>{keys}</Key>
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
