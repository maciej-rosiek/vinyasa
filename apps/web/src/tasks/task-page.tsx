import type { Task } from '@vinyasa/core';
import { ChevronDown, ChevronUp, Ellipsis, MoveHorizontal, Plus } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import { Link, useLocation } from 'wouter';
import { useFocus } from '../lists/use-focus.ts';
import { SelectionBar } from '../lists/selection-bar.tsx';
import { Notice } from '../lists/task-screen.tsx';
import { ProjectMark } from '../pickers/options.tsx';
import { openPicker } from '../pickers/picker-state.ts';
import { useQuery, useRecord, useReplica } from '../replica/index.ts';
import { RichTextEditor, RichTextView } from '../rich-text/index.tsx';
import { BackLink } from '../shell/back-link.tsx';
import { ScreenHeader } from '../shell/screen-header.tsx';
import { Button, IconButton } from '../ui/button.tsx';
import { useSharedValue } from '../ui/keyed-state.ts';
import { useShortcuts } from '../ui/shortcuts.ts';
import { storedFlag } from '../ui/storage.ts';
import { showToast } from '../ui/toasts.tsx';
import { ActivityFeed } from './activity-feed.tsx';
import { useActions } from './actions.ts';
import { Attachments } from './attachments.tsx';
import { openComposer } from './composer-state.ts';
import { viewImage } from './image-viewer.tsx';
import { SubIssues } from './sub-issues.tsx';
import { primaryProjectId } from './statuses.ts';
import { highlighted, openedTask, steppedToTask, visibleTaskIds } from './targets.ts';
import { TaskProperties } from './task-properties.tsx';
import { useScrollMemory } from '../ui/scroll-memory.ts';
import { useDelayedSave } from './use-delayed-save.ts';

const issueIsWide = storedFlag('wide-issue', false);

export function TaskPage({ taskId, isInList = true }: { taskId: string; isInList?: boolean }) {
  const replica = useReplica();
  const task = useRecord('task', taskId);
  const realId = replica.store.realId(taskId);
  const [, navigate] = useLocation();
  const [isSearching, setSearching] = useState(!task);

  useEffect(() => {
    if (realId !== taskId && isInList) {
      navigate(`/issue/${realId}`, { replace: true });
    }
  }, [realId, taskId, isInList, navigate]);

  useEffect(() => {
    openedTask.set(realId);
    highlighted.set(realId);
    void replica.prepareTask(realId);
    void replica
      .openTask(realId)
      .catch(() => undefined)
      .finally(() => setSearching(false));
    return () => openedTask.set(null);
  }, [replica, realId]);

  if (!task) {
    return <Notice message={isSearching ? 'Opening the issue...' : 'This issue does not exist, or you have no access to it.'} />;
  }
  return <TaskDetails key={task.createdAt + (task.creatorId ?? '')} task={task} isInList={isInList} />;
}

function TaskDetails({ task, isInList }: { task: Task; isInList: boolean }) {
  const replica = useReplica();
  const projectId = primaryProjectId(task);
  const project = useRecord('project', projectId);
  const parent = useRecord('task', task.parentId);
  const parentProject = useRecord('project', parent ? primaryProjectId(parent) : null);
  const shownProject = project ?? parentProject;
  useFocus(projectId);
  const isWide = useSharedValue(issueIsWide);
  const pageRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  useScrollMemory(pageRef, `issue-page/${task.id}`);
  useScrollMemory(textRef, `issue/${task.id}`);

  const viewClickedImage = ({ target }: MouseEvent) => {
    const id = target instanceof HTMLImageElement ? target.dataset.imageId : undefined;
    if (id) {
      viewImage(id, replica.store.get('thread', task.id)?.attachments.filter(({ isImage }) => isImage) ?? []);
    }
  };

  const upload = (files: File[]) => {
    for (const file of files) {
      replica.upload(task.id, file).then(
        () => showToast({ title: 'File attached', detail: file.name }),
        (error: Error) => showToast({ title: `${file.name} was not attached`, detail: error.message }),
      );
    }
  };

  return (
    <div data-opened-task="" className="relative flex min-h-0 flex-1 flex-col">
      <ScreenHeader
        url={task.url}
        title={
          <>
            {isInList && <BackLink projectId={shownProject?.id ?? null} />}
            {shownProject && (
              <Link
                href={`/project/${shownProject.id}`}
                className="-mx-1 flex min-w-0 items-center gap-1.5 rounded px-1 text-ink-muted hover:bg-active hover:text-ink"
              >
                <ProjectMark color={shownProject.color} />
                <span className="truncate">{shownProject.name}</span>
              </Link>
            )}
            {shownProject && <span className="text-ink-faint">/</span>}
            {parent && (
              <>
                <Link href={`/issue/${parent.id}`} className="max-w-52 truncate rounded px-1 text-ink-muted hover:bg-active hover:text-ink">
                  {parent.key ?? parent.title}
                </Link>
                <span className="text-ink-faint">/</span>
              </>
            )}
            <span className="truncate">{task.key ?? task.title}</span>
          </>
        }
      >
        {isInList && <Neighbors taskId={task.id} />}
        <IconButton label="Use the full width" aria-pressed={isWide} className="max-md:hidden" onClick={() => issueIsWide.set(!isWide)}>
          <MoveHorizontal size={16} />
        </IconButton>
        <IconButton
          label="Issue actions"
          onClick={(event) => openPicker({ kind: 'actions', taskIds: [task.id], anchor: event.currentTarget })}
        >
          <Ellipsis size={16} />
        </IconButton>
      </ScreenHeader>
      <div ref={pageRef} className="flex min-h-0 flex-1 flex-col overflow-y-auto md:flex-row md:overflow-hidden" data-scroll="">
        <div ref={textRef} className="min-w-0 flex-1 md:overflow-y-auto" data-drag-scroll="">
          <article onClick={viewClickedImage} className={`mx-auto px-6 py-8 lg:px-10 ${isWide ? '' : 'max-w-190'}`}>
            <TaskTitle task={task} />
            <TaskDescription task={task} onFiles={upload} />
            <div className="mt-3 flex gap-1">
              <Button variant="ghost" className="-ml-2.5" onClick={() => openComposer({ parentId: task.id, projectId: null })}>
                <Plus size={14} /> Add sub-issue
              </Button>
            </div>
            <SubIssues parentId={task.id} />
            <Attachments taskId={task.id} onFiles={upload} />
            <ActivityFeed task={task} />
          </article>
        </div>
        <TaskProperties task={task} />
      </div>
      <SelectionBar />
    </div>
  );
}

function Neighbors({ taskId }: { taskId: string }) {
  const ids = useSharedValue(visibleTaskIds);
  const [, navigate] = useLocation();
  const index = ids.indexOf(taskId);
  const go = (step: number) => {
    const next = ids[index + step];
    if (index >= 0 && next !== undefined) {
      steppedToTask.set(next);
      navigate(`/issue/${next}`, { replace: true });
    }
  };
  useShortcuts({ j: () => go(1), k: () => go(-1), escape: () => history.back() });
  if (index < 0) {
    return null;
  }
  return (
    <div className="flex items-center text-ink-faint">
      <span className="px-1 text-mini tabular-nums">
        {index + 1} / {ids.length}
      </span>
      <IconButton label="Previous issue" disabled={index === 0} onClick={() => go(-1)}>
        <ChevronUp size={16} />
      </IconButton>
      <IconButton label="Next issue" disabled={index === ids.length - 1} onClick={() => go(1)}>
        <ChevronDown size={16} />
      </IconButton>
    </div>
  );
}

function fitHeight(field: HTMLTextAreaElement): void {
  field.style.height = '0';
  field.style.height = `${field.scrollHeight}px`;
}

function TaskTitle({ task }: { task: Task }) {
  const actions = useActions();
  const [draft, setDraft] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const title = draft ?? task.title;
  useLayoutEffect(() => {
    if (field.current) {
      fitHeight(field.current);
    }
  }, [title]);
  useEffect(() => {
    const observer = new ResizeObserver(() => {
      if (field.current) {
        fitHeight(field.current);
      }
    });
    if (field.current) {
      observer.observe(field.current);
    }
    return () => observer.disconnect();
  }, []);
  const save = () => {
    const next = draft?.trim() ?? '';
    if (next !== '' && next !== task.title) {
      actions.update([task.id], { title: next });
    }
    setDraft(null);
  };
  return (
    <textarea
      ref={field}
      rows={1}
      aria-label="Title"
      value={title}
      onChange={(event) => setDraft(event.target.value.replaceAll('\n', ' '))}
      onBlur={save}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          event.currentTarget.blur();
        } else if (event.key === 'Escape') {
          event.stopPropagation();
          setDraft(null);
          event.currentTarget.blur();
        }
      }}
      className="block w-full resize-none overflow-hidden bg-transparent text-2xl leading-8 font-semibold tracking-tight"
    />
  );
}

function TaskDescription({ task, onFiles }: { task: Task; onFiles(files: File[]): void }) {
  const actions = useActions();
  const { session } = useReplica();
  const description = useRecord('description', task.id);
  const latestId = useQuery(['task'], (store) => store.realId(task.id), [task.id]);
  const { change, flush } = useDelayedSave(
    useMemo(() => (body: Parameters<typeof actions.describe>[1]) => actions.describe(latestId, body), [actions, latestId]),
  );
  if (!description) {
    return <div className="mt-4 min-h-16" />;
  }
  if (!description.editable) {
    return (
      <div className="mt-4">
        <RichTextView body={description.body} />
        <p className="mt-3 text-mini text-ink-faint">
          This description has an embedded object or special formatting that only {session.provider.name} can edit, so nothing gets lost.{' '}
          <a href={task.url} target="_blank" rel="noreferrer" className="text-accent">
            Edit it there
          </a>
        </p>
      </div>
    );
  }
  return (
    <div className="mt-4 min-h-16">
      <RichTextEditor
        hasTables
        label="Description"
        placeholder="Add a description..."
        body={description.body}
        onChange={change}
        onBlur={flush}
        onFiles={onFiles}
      />
    </div>
  );
}
