import type { ProviderInfo } from '@vinyasa/core';
import { useState } from 'react';
import type { InputHTMLAttributes, ReactNode, SubmitEvent } from 'react';
import { ApiError, api } from '../replica/index.ts';
import { Button } from '../ui/button.tsx';
import { Logo } from '../ui/icons.tsx';

const NOTICE_COOKIE = 'vinyasa_notice';

export function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="flex h-full items-center justify-center overflow-y-auto p-6">
      <div className="flex w-full max-w-80 flex-col items-stretch gap-3">
        <div className="mb-3 flex flex-col items-center gap-5">
          <Logo size={40} />
          <h1 className="text-center text-lg font-semibold">{title}</h1>
        </div>
        {children}
      </div>
    </main>
  );
}

export function Field({ label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <input
      aria-label={label}
      placeholder={label}
      className="h-10 w-full rounded-lg border border-line-strong bg-raised px-3 placeholder:text-ink-faint focus:border-accent"
      {...props}
    />
  );
}

export function Problem({ message }: { message: string | null }) {
  return message === null ? null : (
    <p role="alert" className="text-center text-danger">
      {message}
    </p>
  );
}

export const WIDE = 'h-10 w-full rounded-lg';

export function useAttempt(): { problem: string | null; isBusy: boolean; attempt(work: () => Promise<void>): Promise<void> } {
  const [problem, setProblem] = useState<string | null>(takeNotice);
  const [isBusy, setBusy] = useState(false);
  return {
    problem,
    isBusy,
    async attempt(work) {
      setBusy(true);
      setProblem(null);
      try {
        await work();
      } catch (error) {
        setProblem(error instanceof ApiError ? error.message : 'The server does not answer. Try it again');
      } finally {
        setBusy(false);
      }
    },
  };
}

export function TokenForm({
  provider,
  isBusy,
  onSubmit,
}: {
  provider: ProviderInfo;
  isBusy: boolean;
  onSubmit(work: () => Promise<void>): void;
}) {
  const [token, setToken] = useState('');
  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    onSubmit(() => api.connectWithToken(provider.id, token));
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <Field
        type="password"
        autoComplete="off"
        label={`${provider.name} ${provider.token?.label.toLowerCase() ?? 'token'}`}
        value={token}
        onChange={(event) => setToken(event.target.value)}
      />
      <Button type="submit" className={WIDE} disabled={isBusy || token.trim() === ''}>
        Connect with a token
      </Button>
      {provider.token && (
        <a href={provider.token.helpUrl} target="_blank" rel="noreferrer" className="text-center text-ink-faint hover:text-ink">
          Where do I find it?
        </a>
      )}
    </form>
  );
}

export function takeNotice(): string | null {
  const entry = document.cookie.split('; ').find((cookie) => cookie.startsWith(`${NOTICE_COOKIE}=`));
  if (entry === undefined) {
    return null;
  }
  return decodeURIComponent(entry.slice(NOTICE_COOKIE.length + 1));
}

export function clearNotice(): void {
  document.cookie = `${NOTICE_COOKIE}=; path=/; max-age=0`;
}
