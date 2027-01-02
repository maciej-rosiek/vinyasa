import type { SignInMethodInfo, SignInOptions } from '@vinyasa/core';
import { KeyRound } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { SubmitEvent } from 'react';
import { api } from '../replica/index.ts';
import { Button } from '../ui/button.tsx';
import { GitHubMark, GoogleMark } from './brand-marks.tsx';
import type { OpenedInvitation } from './invitation.ts';
import { Card, Field, Problem, TokenForm, WIDE, clearNotice, useAttempt } from './form.tsx';

export function SignInPage(props: { options: SignInOptions; invitation: OpenedInvitation | null; onSignedIn(): Promise<void> }) {
  const { options, invitation, onSignedIn } = props;
  const { problem, isBusy, attempt } = useAttempt();
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const { methods, tokenProviders, demoToken } = options;
  const [demoProvider] = tokenProviders;
  useEffect(clearNotice, []);

  if (sentTo !== null) {
    return (
      <Card title="Check your email">
        <p className="text-center text-ink-muted">
          If <strong className="font-medium text-ink">{sentTo}</strong> may use this server, a link to sign in is on its way. It works once,
          for 15 minutes.
        </p>
        <Button variant="ghost" className={WIDE} onClick={() => setSentTo(null)}>
          Use another address
        </Button>
      </Card>
    );
  }

  const sendLink = (event: SubmitEvent) => {
    event.preventDefault();
    void attempt(async () => {
      await api.sendSignInLink(email);
      setSentTo(email);
    });
  };
  const connect = (work: () => Promise<void>) =>
    void attempt(async () => {
      await work();
      await onSignedIn();
    });

  const hasForms = options.email || tokenProviders.length > 0;
  return (
    <Card title="Sign in to Vinyasa">
      {invitation?.state === 'valid' && (
        <p className="text-center text-ink-muted">
          Sign in as <strong className="font-medium text-ink">{invitation.preview.email}</strong> to join {invitation.preview.workspaceName}
          .
        </p>
      )}
      {invitation?.state === 'refused' && <p className="text-center text-ink-muted">{invitation.message}.</p>}
      {demoToken !== null && demoProvider && (
        <Button
          variant="primary"
          className={WIDE}
          disabled={isBusy}
          onClick={() => connect(() => api.connectWithToken(demoProvider.id, demoToken))}
        >
          Open the demo workspace
        </Button>
      )}
      {methods.map((method) => (
        <Button key={method.id} className={WIDE} onClick={() => location.assign(signInUrl(method))}>
          <MethodMark method={method} />
          Continue with {method.label}
        </Button>
      ))}
      {demoToken === null && methods.length > 0 && hasForms && <Divider />}
      {options.email && (
        <form onSubmit={sendLink} className="flex flex-col gap-3">
          <Field
            type="email"
            autoComplete="email"
            label="Email address"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
          <Button type="submit" className={WIDE} disabled={isBusy || email === ''}>
            Email me a link
          </Button>
        </form>
      )}
      {demoToken === null &&
        tokenProviders.map((provider) => <TokenForm key={provider.id} provider={provider} isBusy={isBusy} onSubmit={connect} />)}
      <Problem message={problem} />
      {methods.length === 0 && !hasForms && <p className="text-center text-ink-muted">No way to sign in is set up on this server yet.</p>}
    </Card>
  );
}

function signInUrl({ id, kind }: SignInMethodInfo): string {
  return kind === 'provider' ? `/api/connect/${id}` : `/api/sign-in/with/${id}`;
}

function MethodMark({ method }: { method: SignInMethodInfo }) {
  if (method.kind === 'google') {
    return <GoogleMark />;
  }
  return method.kind === 'github' ? <GitHubMark /> : <KeyRound size={15} />;
}

function Divider() {
  return <div className="my-1 border-t border-line" />;
}
