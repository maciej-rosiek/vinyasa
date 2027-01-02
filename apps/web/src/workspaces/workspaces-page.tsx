import type { OpenWorkspace, WorkspaceOverview } from '@vinyasa/core';
import { BUILT_IN_PROVIDER } from '@vinyasa/core';
import { Settings, TriangleAlert } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'wouter';
import { Block, messageOf } from '../agents/parts.tsx';
import { api, useReplica } from '../replica/index.ts';
import { ScreenHeader } from '../shell/screen-header.tsx';
import { Problem, clearNotice, useAttempt } from '../sign-in/form.tsx';
import { Button } from '../ui/button.tsx';
import { SavedField } from '../ui/text-field.tsx';
import { showToast } from '../ui/toasts.tsx';
import { AddWorkspace, NewWorkspaceForm } from './add-workspace.tsx';
import { isBuiltIn } from './built-in.ts';

const ROLE_LABEL = { owner: 'You own it', admin: 'You are an admin', member: 'You are a member' };

export function WorkspacesPage({ onSessionChanged }: { onSessionChanged(): Promise<void> }) {
  const { session } = useReplica();
  const [overview, setOverview] = useState<WorkspaceOverview | null>(null);
  const { problem, isBusy, attempt } = useAttempt();
  const load = useCallback(() => void api.workspaces().then(setOverview, () => undefined), []);
  useEffect(clearNotice, []);
  useEffect(load, [load, session]);

  const change = (work: () => Promise<void>) =>
    void attempt(async () => {
      await work();
      await onSessionChanged();
      load();
    });

  return (
    <>
      <ScreenHeader title="Workspaces" />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-3xl flex-col gap-9 px-6 py-8">
          <Block title="Open workspaces">
            <p className="text-ink-muted">Your lists, your inbox and the search show the issues of all of them together.</p>
            <ul aria-label="Open workspaces" className="mt-2">
              {session.workspaces.map((workspace) => (
                <OpenWorkspaceRow
                  key={workspace.key}
                  workspace={workspace}
                  onClose={() => change(() => api.closeWorkspace(workspace.key))}
                />
              ))}
            </ul>
            <Problem message={problem} />
          </Block>
          {overview?.mayCreate && (
            <Block title="Create a workspace">
              <p className="mb-3 text-ink-muted">Its issues live on this server. You can work there alone or invite people.</p>
              <div className="max-w-96">
                <NewWorkspaceForm isBusy={isBusy} onAdd={change} />
              </div>
            </Block>
          )}
          {overview && overview.closed.length + overview.providers.length > 0 && (
            <Block title="Add a workspace that exists">
              <div className="flex max-w-96 flex-col gap-3">
                <AddWorkspace overview={overview} isBusy={isBusy} onAdd={change} />
              </div>
            </Block>
          )}
          <Block title="Your name">
            <p className="mb-3 text-ink-muted">The people in the workspaces of this server see it. {session.person.email}</p>
            <SavedField
              label="Your name"
              value={session.person.name}
              maxLength={100}
              className="w-72"
              onSave={(name) =>
                void api
                  .renamePerson(name)
                  .then(onSessionChanged, (error: unknown) => showToast({ title: 'Your name was not saved', detail: messageOf(error) }))
              }
            />
          </Block>
        </div>
      </div>
    </>
  );
}

function OpenWorkspaceRow({ workspace, onClose }: { workspace: OpenWorkspace; onClose(): void }) {
  const { key, name, provider, isConnected, role } = workspace;
  const facts = [provider.id === BUILT_IN_PROVIDER ? 'On this server' : provider.name, ...(role === null ? [] : [ROLE_LABEL[role]])];
  return (
    <li className="flex items-center gap-3 border-b border-line/60 py-2.5">
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{name}</span>
        <span className="block truncate text-ink-muted">{facts.join(' · ')}</span>
        {!isConnected && (
          <span className="mt-0.5 flex items-center gap-1.5 text-danger">
            <TriangleAlert size={13} className="shrink-0" /> The connection ended. Connect {provider.name} again below.
          </span>
        )}
      </span>
      {isBuiltIn(workspace) && (
        <Link
          href={`/workspace/${key}`}
          aria-label={`Settings of ${name}`}
          className="inline-flex h-7 items-center gap-1.5 rounded-md border border-line-strong bg-raised px-2.5 font-medium hover:bg-active"
        >
          <Settings size={13} /> Settings
        </Link>
      )}
      <Button variant="ghost" aria-label={`Close ${name}`} title="Hide it from your lists. You can open it again" onClick={onClose}>
        Close
      </Button>
    </li>
  );
}
