import type { AgentAccess, AgentRequest, SessionInfo } from '@vinyasa/core';
import { TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { ApiError, api } from '../replica/index.ts';
import { Card, Problem, WIDE, useAttempt } from '../sign-in/form.tsx';
import { Button } from '../ui/button.tsx';
import { AccessChoice } from './access-choice.tsx';
import { WorkspaceChoice } from './workspace-choice.tsx';

type Found =
  | { state: 'loading' }
  | { state: 'refused'; message: string }
  | { state: 'pending'; request: AgentRequest }
  | { state: 'answered' };

export function ApprovePage({ session, onSessionChanged }: { session: SessionInfo; onSessionChanged(): Promise<void> }) {
  const [found, setFound] = useState<Found>({ state: 'loading' });
  const [access, setAccess] = useState<AgentAccess>('read');
  const [workspaces, setWorkspaces] = useState(() => session.workspaces.map(({ key }) => key));
  const { problem, isBusy, attempt } = useAttempt();

  useEffect(() => {
    let isCurrent = true;
    api.agentRequest().then(
      (request) => {
        if (isCurrent) {
          setFound({ state: 'pending', request });
          setAccess(request.access);
        }
      },
      (error: unknown) => {
        if (error instanceof ApiError && error.status === 401) {
          void onSessionChanged();
        } else if (isCurrent) {
          setFound({ state: 'refused', message: error instanceof ApiError ? error.message : 'The server does not answer' });
        }
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [onSessionChanged]);

  if (found.state === 'loading') {
    return null;
  }
  if (found.state !== 'pending') {
    return (
      <Card title={found.state === 'answered' ? 'You can close this page' : 'Nothing to approve'}>
        <p className="text-center text-ink-muted">{found.state === 'answered' ? 'The app has your answer.' : `${found.message}.`}</p>
        <Button className={WIDE} onClick={() => location.assign('/')}>
          Open Vinyasa
        </Button>
      </Card>
    );
  }

  const { request } = found;
  const { appName, appHost, returnsTo, returnsToThisComputer } = request;
  const answer = (work: () => Promise<{ url: string }>) =>
    void attempt(async () => {
      const { url } = await work();
      setFound({ state: 'answered' });
      location.assign(url);
    });
  return (
    <Card title={`Connect ${appName} to Vinyasa?`}>
      <p className="-mt-3 mb-1 text-center text-ink-muted">
        It will work{' '}
        {session.workspaces.length === 1 && (
          <>
            in <strong className="font-medium text-ink">{session.workspaces[0]?.name}</strong>{' '}
          </>
        )}
        as {session.person.email}.
      </p>
      <WorkspaceChoice workspaces={session.workspaces} chosen={workspaces} onChange={setWorkspaces} />
      {request.access === 'write' ? (
        <AccessChoice value={access} onChange={setAccess} />
      ) : (
        <p className="rounded-lg border border-line-strong bg-raised p-3 text-ink-muted">
          It asks only to read: the issues, comments, projects and people that you see.
        </p>
      )}
      {appHost === null ? (
        <Warning>
          The app chose its name itself, and nobody checked it. Your answer goes to{' '}
          <strong className="font-medium text-ink">{returnsToThisComputer ? 'a program on this computer' : returnsTo}</strong>. Continue
          only if you started this yourself.
        </Warning>
      ) : (
        <p className="text-center text-ink-muted">
          The app belongs to <strong className="font-medium text-ink">{appHost}</strong>. Your answer goes to{' '}
          {returnsToThisComputer ? 'a program on this computer. Continue only if you started this yourself' : returnsTo}.
        </p>
      )}
      <div className="mt-2 flex gap-2">
        <Button className="h-10 flex-1 rounded-lg" disabled={isBusy} onClick={() => answer(() => api.refuseAgent())}>
          Cancel
        </Button>
        <Button
          variant="primary"
          className="h-10 flex-1 rounded-lg"
          disabled={isBusy || workspaces.length === 0}
          onClick={() => answer(() => api.approveAgent({ requestId: request.id, access, workspaces }))}
        >
          Connect
        </Button>
      </div>
      <Problem message={problem} />
      <p className="text-center text-ink-faint">You can disconnect it at any time under Connected agents.</p>
    </Card>
  );
}

function Warning({ children }: { children: ReactNode }) {
  return (
    <p className="flex gap-2.5 rounded-lg border border-line-strong bg-raised p-3 text-ink-muted">
      <TriangleAlert size={15} className="mt-0.5 shrink-0 text-danger" />
      <span>{children}</span>
    </p>
  );
}
