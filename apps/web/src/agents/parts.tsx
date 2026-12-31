import type { ReactNode } from 'react';
import { ApiError } from '../replica/index.ts';
import { CodeFrame } from '../rich-text/code-frame.tsx';

export function Snippet({ label, text }: { label: string; text: string }) {
  return (
    <div className="rich-text mt-3">
      <div className="mb-1 text-mini text-ink-faint">{label}</div>
      <CodeFrame text={text}>
        <code>{text}</code>
      </CodeFrame>
    </div>
  );
}

export function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <h2 className="mb-2 text-body font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export function messageOf(error: unknown): string {
  return error instanceof ApiError ? error.message : 'The server does not answer';
}
