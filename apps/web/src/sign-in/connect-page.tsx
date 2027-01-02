import type { Person, WorkspaceOverview } from '@vinyasa/core';
import { useEffect } from 'react';
import { api } from '../replica/index.ts';
import { AddWorkspace, NewWorkspaceForm } from '../workspaces/add-workspace.tsx';
import { Card, Problem, clearNotice, useAttempt } from './form.tsx';

export function ConnectPage({ person, overview, onChanged }: { person: Person; overview: WorkspaceOverview; onChanged(): Promise<void> }) {
  const { problem, isBusy, attempt } = useAttempt();
  useEffect(clearNotice, []);
  const then = (work: () => Promise<void>) =>
    void attempt(async () => {
      await work();
      await onChanged();
    });
  const hasOthers = overview.closed.length + overview.providers.length > 0;
  return (
    <Card title="Choose where you work">
      {overview.mayCreate && (
        <>
          <p className="text-center text-ink-muted">Create a workspace here, for yourself or for a team.</p>
          <NewWorkspaceForm isBusy={isBusy} onAdd={then} />
        </>
      )}
      {overview.mayCreate && hasOthers && <div className="my-2 border-t border-line" />}
      {overview.providers.length > 0 && (
        <p className="text-center text-ink-muted">
          In a connected tracker, everything you do happens under your own name, with the access that you have there.
        </p>
      )}
      <AddWorkspace overview={overview} isBusy={isBusy} onAdd={then} />
      <Problem message={problem} />
      <p className="mt-4 text-center text-ink-faint">
        Signed in as {person.email}.{' '}
        <button type="button" className="text-ink-muted hover:text-ink" onClick={() => then(api.signOut)}>
          Sign out
        </button>
      </p>
    </Card>
  );
}
