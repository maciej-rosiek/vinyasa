import type { ChangedFile, PullRequestDetails, ReviewThread } from '@vinyasa/core';
import { ChevronDown, ChevronRight, Columns2, Copy, Rows2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Notice } from '../lists/task-screen.tsx';
import { Button, IconButton } from '../ui/button.tsx';
import { copyText } from '../ui/copy.ts';
import { useSharedValue } from '../ui/keyed-state.ts';
import { ResizablePanel, panelSize } from '../ui/resizable-panel.tsx';
import { useShortcuts } from '../ui/shortcuts.ts';
import { storedChoice } from '../ui/storage.ts';
import { setViewed, useChangedFiles } from './details.ts';
import type { Act } from './details.ts';
import { DIFF_LINE_PX, FileDiff } from './diff.tsx';
import type { DiffLayout } from './diff.tsx';
import { useDrafts } from './drafts.ts';
import type { DraftComment } from './drafts.ts';
import { DiffStat, FileTree, inTreeOrder } from './file-tree.tsx';
import { hunksOf } from './patch.ts';

const LARGE_FILE_LINES = 1_500;
const MOUNT_MARGIN = '1200px 0px';
const NO_THREADS: ReviewThread[] = [];
const NO_DRAFTS: DraftComment[] = [];

const treeSize = panelSize('review-files', { initial: 260, min: 160, max: 640 });
const diffLayout = storedChoice<DiffLayout>('diff-layout', ['unified', 'split'], 'unified');

export function Changes({ details, act }: { details: PullRequestDetails; act: Act }) {
  const { pullRequest, threads } = details;
  const { data, problem } = useChangedFiles(pullRequest, pullRequest.headCommit);
  const layout = useSharedValue(diffLayout);
  const drafts = useDrafts(pullRequest);
  const [currentPath, setCurrentPath] = useState<string | null>(null);
  const [folded, setFolded] = useState<ReadonlyMap<string, boolean>>(new Map());
  const listRef = useRef<HTMLDivElement>(null);
  const files = useMemo(() => inTreeOrder(data?.files ?? []), [data]);
  const threadsByPath = useMemo(() => Map.groupBy(threads, ({ path }) => path), [threads]);
  const draftsByPath = useMemo(() => Map.groupBy(drafts, ({ path }) => path), [drafts]);
  const isLoaded = data !== null;

  const sectionOf = (path: string) => listRef.current?.querySelector(`[data-file="${CSS.escape(path)}"]`);
  const open = (path: string) => {
    setCurrentPath(path);
    sectionOf(path)?.scrollIntoView({ block: 'start' });
  };
  const move = (step: number) => {
    const index = files.findIndex(({ path }) => path === currentPath);
    const next = files[index < 0 ? 0 : index + step];
    if (next) {
      open(next.path);
    }
  };
  const isFolded = (file: ChangedFile) => folded.get(file.path) ?? file.isViewed;
  const fold = (path: string, on: boolean) => setFolded(new Map(folded).set(path, on));
  const mark = (file: ChangedFile) => {
    fold(file.path, !file.isViewed);
    void setViewed(pullRequest, file.path, !file.isViewed);
  };

  useShortcuts({
    j: () => move(1),
    k: () => move(-1),
    v: () => {
      const file = files.find(({ path }) => path === currentPath);
      if (file) {
        mark(file);
      }
    },
  });

  useEffect(() => {
    if (isLoaded && location.hash !== '') {
      open(decodeURIComponent(location.hash.slice(1)));
    }
  }, [isLoaded]);

  useEffect(() => {
    const list = listRef.current;
    if (!list) {
      return;
    }
    const follow = () => {
      const top = list.getBoundingClientRect().top + 8;
      const current = [...list.querySelectorAll<HTMLElement>('[data-file]')].find(
        (section) => section.getBoundingClientRect().bottom > top,
      );
      setCurrentPath(current?.dataset.file ?? null);
    };
    list.addEventListener('scroll', follow, { passive: true });
    return () => list.removeEventListener('scroll', follow);
  }, [isLoaded]);

  if (data === null) {
    return <Notice message={problem ?? 'Reading the changes...'} />;
  }
  const viewed = files.filter(({ isViewed }) => isViewed).length;
  return (
    <div className="flex min-h-0 flex-1">
      <ResizablePanel
        size={treeSize}
        edge="right"
        label="Resize the list of files"
        className="relative w-(--panel-width) max-w-[50%] shrink-0 border-r border-line max-md:hidden"
      >
        <div className="h-full overflow-y-auto">
          <FileTree files={files} currentPath={currentPath} onOpen={open} />
        </div>
      </ResizablePanel>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-9 shrink-0 items-center gap-3 border-b border-line px-4 text-ink-muted">
          <span className="tabular-nums">
            {viewed} of {files.length} viewed
          </span>
          <DiffStat {...pullRequest} />
          <span className="flex-1" />
          <IconButton label="One column" aria-pressed={layout === 'unified'} onClick={() => diffLayout.set('unified')}>
            <Rows2 size={14} />
          </IconButton>
          <IconButton label="Side by side" aria-pressed={layout === 'split'} onClick={() => diffLayout.set('split')}>
            <Columns2 size={14} />
          </IconButton>
        </div>
        <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto">
          {!data.isComplete && (
            <p className="px-4 pt-3 text-ink-muted">This pull request has more files than can be shown here. Open it on the code host.</p>
          )}
          {files.map((file) => (
            <FileSection
              key={file.path}
              file={file}
              details={details}
              layout={layout}
              threads={threadsByPath.get(file.path) ?? NO_THREADS}
              drafts={draftsByPath.get(file.path) ?? NO_DRAFTS}
              isFolded={isFolded(file)}
              act={act}
              onFold={(on) => fold(file.path, on)}
              onMark={() => mark(file)}
            />
          ))}
          <div className="h-[40vh]" />
        </div>
      </div>
    </div>
  );
}

interface FileSectionProps {
  file: ChangedFile;
  details: PullRequestDetails;
  layout: DiffLayout;
  threads: ReviewThread[];
  drafts: DraftComment[];
  isFolded: boolean;
  act: Act;
  onFold(on: boolean): void;
  onMark(): void;
}

function FileSection({ file, isFolded, onFold, onMark, ...diff }: FileSectionProps) {
  const { path, previousPath, change, patch, isViewed } = file;
  return (
    <section data-file={path} aria-label={path} className="border-b border-line">
      <header className="sticky top-0 z-20 flex h-10 items-center gap-2 border-b border-line bg-app pr-3 pl-2">
        <IconButton label={isFolded ? 'Show the changes' : 'Hide the changes'} className="size-6" onClick={() => onFold(!isFolded)}>
          {isFolded ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
        </IconButton>
        <h3 title={path} className="min-w-0 truncate font-mono text-mini">
          {previousPath !== null && <span className="text-ink-faint">{previousPath} → </span>}
          {path}
        </h3>
        <IconButton label="Copy the path" className="size-6" onClick={() => copyText(path, 'Path copied')}>
          <Copy size={12} />
        </IconButton>
        <DiffStat {...file} />
        <span className="flex-1" />
        <label className="flex shrink-0 items-center gap-1.5 text-ink-muted">
          <input type="checkbox" checked={isViewed} onChange={onMark} className="accent-(--accent)" />
          Viewed
        </label>
      </header>
      {!isFolded &&
        (patch === null ? (
          <p className="px-4 py-3 text-ink-faint">
            {change === 'renamed' ? 'Renamed without changes.' : 'No text to show: a binary or a very large file.'}
          </p>
        ) : (
          <LazyDiff file={file} {...diff} />
        ))}
    </section>
  );
}

function LazyDiff(props: Omit<FileSectionProps, 'isFolded' | 'onFold' | 'onMark'>) {
  const { file } = props;
  const lines = useMemo(() => hunksOf(file).reduce((sum, hunk) => sum + hunk.lines.length + 1, 0), [file]);
  const [isNear, setNear] = useState(false);
  const [isWanted, setWanted] = useState(lines <= LARGE_FILE_LINES);
  const placeholder = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!placeholder.current) {
      return;
    }
    const root = placeholder.current.closest('.overflow-y-auto');
    const observer = new IntersectionObserver(([entry]) => entry?.isIntersecting && setNear(true), { root, rootMargin: MOUNT_MARGIN });
    observer.observe(placeholder.current);
    return () => observer.disconnect();
  }, [isWanted]);
  if (!isWanted) {
    return (
      <div className="px-4 py-3">
        <Button onClick={() => setWanted(true)}>Show {lines.toLocaleString()} lines</Button>
      </div>
    );
  }
  return isNear ? <FileDiff {...props} /> : <div ref={placeholder} style={{ height: lines * DIFF_LINE_PX }} />;
}
