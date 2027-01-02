import type { Person } from '@vinyasa/core';
import { api } from '../replica/index.ts';
import { Button } from '../ui/button.tsx';
import { Card, Problem, WIDE, useAttempt } from './form.tsx';
import type { OpenedInvitation } from './invitation.ts';

export function JoinPage(props: {
  invitation: OpenedInvitation;
  person: Person;
  onJoined(): Promise<void>;
  onSignOut(): Promise<void>;
  onDismiss(): void;
}) {
  const { invitation, person, onJoined, onSignOut, onDismiss } = props;
  const { problem, isBusy, attempt } = useAttempt();
  if (invitation.state === 'reading') {
    return null;
  }
  if (invitation.state === 'refused') {
    return (
      <Card title="You cannot join">
        <p className="text-center text-ink-muted">{invitation.message}.</p>
        <Button className={WIDE} onClick={onDismiss}>
          Continue to Vinyasa
        </Button>
      </Card>
    );
  }
  const { workspaceName, invitedBy, email } = invitation.preview;
  const isForThisPerson = email === person.email.toLowerCase();
  return (
    <Card title={`Join ${workspaceName}`}>
      <p className="mb-2 text-center text-ink-muted">
        {invitedBy} invited <strong className="font-medium text-ink">{email}</strong> to this workspace.
      </p>
      {isForThisPerson ? (
        <Button
          variant="primary"
          className={WIDE}
          disabled={isBusy}
          onClick={() =>
            void attempt(async () => {
              await api.join(invitation.token);
              await onJoined();
            })
          }
        >
          Join
        </Button>
      ) : (
        <>
          <p className="text-center text-ink-muted">You are signed in as {person.email}. Sign in with the invited address to join.</p>
          <Button className={WIDE} disabled={isBusy} onClick={() => void attempt(onSignOut)}>
            Use another address
          </Button>
        </>
      )}
      <Button variant="ghost" className={WIDE} onClick={onDismiss}>
        Not now
      </Button>
      <Problem message={problem} />
    </Card>
  );
}
