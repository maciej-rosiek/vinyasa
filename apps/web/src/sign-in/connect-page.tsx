import type { Person, ProviderInfo } from '@vinyasa/core';
import { useEffect } from 'react';
import { api } from '../replica/index.ts';
import { Button } from '../ui/button.tsx';
import { Card, Problem, TokenForm, WIDE, clearNotice, useAttempt } from './form.tsx';

export function ConnectPage({ person, providers, onChanged }: { person: Person; providers: ProviderInfo[]; onChanged(): Promise<void> }) {
  const { problem, isBusy, attempt } = useAttempt();
  useEffect(clearNotice, []);
  const then = (work: () => Promise<void>) =>
    void attempt(async () => {
      await work();
      await onChanged();
    });
  return (
    <Card title={providers.length === 1 ? `Connect your ${providers[0]?.name} account` : 'Connect your account'}>
      <p className="mb-2 text-center text-ink-muted">
        Everything you do here happens under your own name there, with the access that you have there.
      </p>
      {providers.map((provider) => (
        <div key={provider.id} className="flex flex-col gap-3">
          {provider.oauth && (
            <Button variant="primary" className={WIDE} onClick={() => location.assign(`/api/connect/${provider.id}`)}>
              Connect {provider.name}
            </Button>
          )}
          {provider.token && <TokenForm provider={provider} isBusy={isBusy} onSubmit={then} />}
        </div>
      ))}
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
