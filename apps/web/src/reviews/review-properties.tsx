import { stageOf } from '@vinyasa/core';
import type { CodePerson, PullRequestDetails, PullRequestOptions, Reviewer } from '@vinyasa/core';
import { STAGE_LABEL } from '@vinyasa/lists';
import { CornerDownRight, GitBranch, Plus } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'wouter';
import { Dot } from '../pickers/options.tsx';
import { useQuery } from '../replica/index.ts';
import { copyText } from '../ui/copy.ts';
import { StatusIcon } from '../ui/icons.tsx';
import { Menu } from '../ui/menu.tsx';
import type { MenuOption } from '../ui/menu.tsx';
import { ResizablePanel, panelSize } from '../ui/resizable-panel.tsx';
import { CodeAvatar } from './code-avatar.tsx';
import { useOptions } from './details.ts';
import type { Act } from './details.ts';
import { mergeProblem } from './merge-button.tsx';
import { CheckIcon, OPINION_LABEL, OpinionIcon, StageIcon } from './stage-icon.tsx';

const propertiesSize = panelSize('review-properties', { initial: 272, min: 220, max: 560 });

type Editable = 'reviewers' | 'assignees' | 'labels' | 'base';

export function ReviewProperties({ details, act }: { details: PullRequestDetails; act: Act }) {
  const { pullRequest, labels, assignees, checks, mayTriage, mayUpdate } = details;
  const { data: options } = useOptions(pullRequest, mayTriage || mayUpdate);
  const [editing, setEditing] = useState<{ what: Editable; anchor: Element } | null>(null);
  const isOpen = pullRequest.state === 'open' || pullRequest.state === 'draft';
  const problem = isOpen ? mergeProblem(details) : null;
  const edit = (what: Editable) => (anchor: Element) => setEditing(editing ? null : { what, anchor });
  return (
    <ResizablePanel
      size={propertiesSize}
      edge="left"
      label="Resize the properties"
      className="relative w-full shrink-0 border-line max-md:border-t md:w-(--panel-width) md:max-w-[60%] md:border-l"
    >
      <aside aria-label="Properties" className="flex flex-col gap-5 px-4 py-6 md:h-full md:overflow-y-auto">
        <Group title="Status">
          <Line icon={<StageIcon stage={stageOf(pullRequest)} />}>{STAGE_LABEL[stageOf(pullRequest)]}</Line>
          {problem !== null && <p className="px-2 text-mini text-ink-faint">{problem}</p>}
        </Group>
        <Group title="Reviewers" onEdit={mayTriage && isOpen ? edit('reviewers') : undefined}>
          {pullRequest.reviewers.map((reviewer) => (
            <Line key={reviewer.login} icon={<CodeAvatar user={reviewer} />} title={OPINION_LABEL[reviewer.state]}>
              <span className="min-w-0 flex-1 truncate">{reviewer.name}</span>
              <OpinionIcon state={reviewer.state} />
            </Line>
          ))}
          {pullRequest.reviewers.length === 0 && <Empty>Nobody yet</Empty>}
        </Group>
        <Group title="Issues">
          <LinkedIssues taskIds={pullRequest.taskIds} />
        </Group>
        <Group title="Checks">
          {checks.length === 0 && <Empty>No checks</Empty>}
          {checks.map(({ id, name, state, url }) => (
            <Line key={id} icon={<CheckIcon state={state} />}>
              {url === null ? (
                <span className="truncate">{name}</span>
              ) : (
                <a href={url} target="_blank" rel="noreferrer" title={name} className="truncate hover:text-accent">
                  {name}
                </a>
              )}
            </Line>
          ))}
        </Group>
        <Group title="Labels" onEdit={mayTriage ? edit('labels') : undefined}>
          {labels.map(({ id, name, color }) => (
            <Line key={id} icon={<Dot color={color} />}>
              <span className="truncate">{name}</span>
            </Line>
          ))}
          {labels.length === 0 && <Empty>None</Empty>}
        </Group>
        <Group title="Assignees" onEdit={mayTriage ? edit('assignees') : undefined}>
          {assignees.map((assignee) => (
            <Line key={assignee.id} icon={<CodeAvatar user={assignee} />}>
              <span className="truncate">{assignee.name}</span>
            </Line>
          ))}
          {assignees.length === 0 && <Empty>Nobody</Empty>}
        </Group>
        <Group title="Branches">
          <button
            type="button"
            title="Copy the name of the branch"
            onClick={() => copyText(pullRequest.branch, 'Branch name copied')}
            className="flex min-h-7 w-full items-center gap-2 rounded-md px-2 text-left hover:bg-active"
          >
            <GitBranch size={14} className="shrink-0 text-ink-faint" />
            <span className="truncate font-mono text-mini">{pullRequest.branch}</span>
          </button>
          <button
            type="button"
            disabled={!mayUpdate || !isOpen}
            title={`Merges into ${pullRequest.baseBranch}`}
            onClick={(event) => edit('base')(event.currentTarget)}
            className="flex min-h-7 w-full items-center gap-2 rounded-md px-2 text-left text-ink-muted enabled:hover:bg-active"
          >
            <CornerDownRight size={14} className="shrink-0 text-ink-faint" />
            <span className="truncate font-mono text-mini">{pullRequest.baseBranch}</span>
          </button>
        </Group>
      </aside>
      {editing && <Editor {...editing} details={details} options={options} act={act} onClose={() => setEditing(null)} />}
    </ResizablePanel>
  );
}

function Editor(props: {
  what: Editable;
  anchor: Element;
  details: PullRequestDetails;
  options: PullRequestOptions | null;
  act: Act;
  onClose(): void;
}) {
  const { what, anchor, details, options, act, onClose } = props;
  const { pullRequest, labels, assignees } = details;
  const shared = { anchor, onClose, placement: 'bottom-end' as const, emptyMessage: options ? 'Nothing found' : 'Loading...' };
  const people = options?.people ?? [];

  switch (what) {
    case 'reviewers': {
      const requested = pullRequest.reviewers.filter(({ state }) => state === 'requested');
      const others = requested.filter(({ id }) => !people.some((person) => person.id === id));
      const candidates = people.filter(({ login }) => login !== pullRequest.author.login);
      const idsOf = (reviewers: Reviewer[], kind: Reviewer['kind']) => reviewers.filter((own) => own.kind === kind).map(({ id }) => id);
      return (
        <Menu
          {...shared}
          isMultiple
          placeholder="Ask for a review..."
          options={[...others, ...candidates].map((person) =>
            personOption(
              person,
              requested.some(({ id }) => id === person.id),
            ),
          )}
          onChoose={(id) => {
            const isOn = requested.some((reviewer) => reviewer.id === id);
            const kept = requested.filter((reviewer) => reviewer.id !== id);
            const userIds = [...idsOf(kept, 'user'), ...(isOn ? [] : [id])];
            const action = { type: 'requestReviews' as const, userIds, teamIds: idsOf(kept, 'team'), botIds: idsOf(kept, 'bot') };
            void act(action, 'The reviewers were not changed');
          }}
        />
      );
    }
    case 'assignees':
      return (
        <Menu
          {...shared}
          isMultiple
          placeholder="Assign to..."
          options={people.map((person) =>
            personOption(
              person,
              assignees.some(({ id }) => id === person.id),
            ),
          )}
          onChoose={(id) => void act({ type: 'update', assigneeIds: toggled(assignees, id) }, 'The assignees were not changed')}
        />
      );
    case 'labels':
      return (
        <Menu
          {...shared}
          isMultiple
          placeholder="Labels..."
          options={(options?.labels ?? []).map(({ id, name, color }) => ({
            id,
            label: name,
            icon: <Dot color={color} />,
            checked: labels.some((label) => label.id === id),
          }))}
          onChoose={(id) => void act({ type: 'update', labelIds: toggled(labels, id) }, 'The labels were not changed')}
        />
      );
    case 'base':
      return (
        <Menu
          {...shared}
          placeholder="Merge into..."
          options={(options?.branches ?? [])
            .filter((branch) => branch !== pullRequest.branch)
            .map((branch) => ({ id: branch, label: branch, checked: branch === pullRequest.baseBranch }))}
          optionsFor={(query) => (query.trim() === '' ? [] : [{ id: query.trim(), label: query.trim(), hint: 'as typed' }])}
          onChoose={(baseBranch) => void act({ type: 'update', baseBranch }, 'The base branch was not changed')}
        />
      );
  }
}

function personOption({ id, name, login, photo }: CodePerson, checked: boolean): MenuOption {
  return {
    id,
    label: name,
    hint: name === login ? undefined : login,
    keywords: login,
    icon: <CodeAvatar user={{ name, login, photo }} />,
    checked,
  };
}

function toggled(items: readonly { id: string }[], id: string): string[] {
  const ids = items.map((item) => item.id);
  return ids.includes(id) ? ids.filter((own) => own !== id) : [...ids, id];
}

function LinkedIssues({ taskIds }: { taskIds: readonly string[] }) {
  const tasks = useQuery(['task'], (store) => taskIds.map((id) => ({ id, task: store.get('task', id) })), [taskIds]);
  if (tasks.length === 0) {
    return <Empty>Put the link of an issue into the description</Empty>;
  }
  return tasks.map(({ id, task }) => (
    <Link key={id} href={`/issue/${id}`} title={task?.title} className="flex min-h-7 items-center gap-2 rounded-md px-2 hover:bg-active">
      <StatusIcon kind={task?.statusKind ?? 'backlog'} />
      {task?.key && <span className="shrink-0 text-ink-faint">{task.key}</span>}
      <span className="truncate">{task?.title ?? 'Open the issue'}</span>
    </Link>
  ));
}

function Group({ title, onEdit, children }: { title: string; onEdit?: ((anchor: Element) => void) | undefined; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <h2 className="mb-1 flex h-6 items-center px-2 text-mini font-medium text-ink-faint">
        <span className="flex-1">{title}</span>
        {onEdit && (
          <button
            type="button"
            aria-label={`Change the ${title.toLowerCase()}`}
            title={`Change the ${title.toLowerCase()}`}
            onClick={(event) => onEdit(event.currentTarget)}
            className="flex size-6 items-center justify-center rounded-md hover:bg-active hover:text-ink"
          >
            <Plus size={13} />
          </button>
        )}
      </h2>
      {children}
    </section>
  );
}

function Line({ icon, title, children }: { icon: ReactNode; title?: string; children: ReactNode }) {
  return (
    <div title={title} className="flex min-h-7 items-center gap-2 px-2">
      <span className="flex w-4.5 shrink-0 justify-center">{icon}</span>
      {children}
    </div>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="px-2 text-ink-faint">{children}</p>;
}
