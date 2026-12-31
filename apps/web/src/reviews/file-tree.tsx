import type { ChangedFile } from '@vinyasa/core';
import { Check, ChevronDown, FileDiff, FileMinus, FilePen, FilePlus } from 'lucide-react';
import { useMemo } from 'react';

const ICONS: Record<ChangedFile['change'], { Icon: typeof FileDiff; color: string }> = {
  added: { Icon: FilePlus, color: 'text-added' },
  removed: { Icon: FileMinus, color: 'text-danger' },
  modified: { Icon: FileDiff, color: 'text-ink-faint' },
  renamed: { Icon: FilePen, color: 'text-attention' },
};

const INDENT_PX = 12;

type Row = { kind: 'folder'; name: string; depth: number; path: string } | { kind: 'file'; name: string; depth: number; file: ChangedFile };

export function inTreeOrder(files: readonly ChangedFile[]): ChangedFile[] {
  return treeOf(files).flatMap((row) => (row.kind === 'file' ? [row.file] : []));
}

export function FileTree(props: { files: readonly ChangedFile[]; currentPath: string | null; onOpen(path: string): void }) {
  const { files, currentPath, onOpen } = props;
  const rows = useMemo(() => treeOf(files), [files]);
  return (
    <ul aria-label="Changed files" className="p-2">
      {rows.map((row) => (
        <li key={row.kind === 'file' ? row.file.path : `${row.path}/`}>
          {row.kind === 'folder' ? (
            <span className="flex h-7 items-center gap-1.5 px-2 text-ink-faint" style={{ paddingLeft: 8 + row.depth * INDENT_PX }}>
              <ChevronDown size={12} className="shrink-0" />
              <span className="truncate" title={row.path}>
                {row.name}
              </span>
            </span>
          ) : (
            <FileButton row={row} isCurrent={row.file.path === currentPath} onOpen={onOpen} />
          )}
        </li>
      ))}
    </ul>
  );
}

function FileButton({ row, isCurrent, onOpen }: { row: Row & { kind: 'file' }; isCurrent: boolean; onOpen(path: string): void }) {
  const { file, name, depth } = row;
  const { Icon, color } = ICONS[file.change];
  return (
    <button
      type="button"
      title={file.path}
      aria-current={isCurrent ? 'true' : undefined}
      onClick={() => onOpen(file.path)}
      style={{ paddingLeft: 8 + depth * INDENT_PX }}
      className={`flex h-7 w-full items-center gap-1.5 rounded-md pr-2 text-left ${isCurrent ? 'bg-active' : 'hover:bg-hover'} ${file.isViewed ? 'text-ink-faint' : ''}`}
    >
      <Icon size={13} className={`shrink-0 ${color}`} />
      <span className="min-w-0 flex-1 truncate">{name}</span>
      {file.isViewed ? <Check size={12} className="shrink-0" aria-label="Viewed" /> : <DiffStat {...file} />}
    </button>
  );
}

export function DiffStat({ additions, deletions }: { additions: number; deletions: number }) {
  return (
    <span className="flex shrink-0 gap-1 text-mini tabular-nums">
      {additions > 0 && <span className="text-added">+{additions}</span>}
      {deletions > 0 && <span className="text-danger">-{deletions}</span>}
    </span>
  );
}

interface Folder {
  folders: Map<string, Folder>;
  files: ChangedFile[];
}

function treeOf(files: readonly ChangedFile[]): Row[] {
  const root: Folder = { folders: new Map(), files: [] };
  for (const file of files) {
    let folder = root;
    for (const part of file.path.split('/').slice(0, -1)) {
      const next: Folder = folder.folders.get(part) ?? { folders: new Map(), files: [] };
      folder.folders.set(part, next);
      folder = next;
    }
    folder.files.push(file);
  }
  return rowsOf(root, 0, '');
}

function rowsOf({ folders, files }: Folder, depth: number, parentPath: string): Row[] {
  const byText = (left: string, right: string) => left.localeCompare(right);
  return [
    ...[...folders]
      .toSorted(([left], [right]) => byText(left, right))
      .flatMap(([first, start]): Row[] => {
        let [name, folder] = [first, start];
        for (let only = onlyFolderIn(folder); only; only = onlyFolderIn(folder)) {
          name = `${name}/${only[0]}`;
          [, folder] = only;
        }
        const path = `${parentPath}${name}`;
        return [{ kind: 'folder', name, depth, path }, ...rowsOf(folder, depth + 1, `${path}/`)];
      }),
    ...files
      .toSorted((left, right) => byText(left.path, right.path))
      .map((file): Row => ({ kind: 'file', name: file.path.split('/').at(-1) ?? file.path, depth, file })),
  ];
}

function onlyFolderIn({ folders, files }: Folder): [string, Folder] | undefined {
  const [only, ...others] = folders;
  return files.length === 0 && others.length === 0 ? only : undefined;
}
