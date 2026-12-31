import type { Command, SessionAnswer, SessionInfo } from '@vinyasa/core';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, Replica, api } from './replica/index.ts';
import { showToast } from './ui/toasts.tsx';
import { readStored, writeStored } from './ui/storage.ts';

export type SessionView = { state: 'loading' } | { state: 'unreachable' } | SessionAnswer;

const REFUSED_TITLE: Partial<Record<Command['type'], string>> = {
  createTask: 'The issue was not created',
  deleteTask: 'The issue was not deleted',
  addComment: 'The comment was not added',
  describeTask: 'The description was not saved',
};

export function useSession(): { view: SessionView; replica: Replica | null; reload(): Promise<void> } {
  const [view, setView] = useState<SessionView>(rememberedSession);
  const [replica, setReplica] = useState<Replica | null>(null);

  const reload = useCallback(async () => {
    try {
      const answer = await api.session();
      remember(answer);
      setView((current) => (JSON.stringify(current) === JSON.stringify(answer) ? current : answer));
    } catch (error) {
      setView((current) => (current.state === 'connected' ? current : { state: 'unreachable' }));
      if (error instanceof ApiError && error.status < 500) {
        showToast({ title: 'The session could not be read', detail: error.message });
      }
    }
  }, []);

  useEffect(() => void reload(), [reload]);

  const session = view.state === 'connected' ? view.session : null;
  useEffect(() => {
    if (!session) {
      setReplica(null);
      return;
    }
    const next = new Replica(session, {
      refused: (command, message) => showToast({ title: REFUSED_TITLE[command.type] ?? 'The change was not saved', detail: message }),
      sessionChanged: () => void reload(),
      signedOut: () => {
        remember(null);
        void reload();
      },
    });
    let isCurrent = true;
    void next.start().then(() => isCurrent && setReplica(next));
    return () => {
      isCurrent = false;
      next.stop();
    };
  }, [session, reload]);

  return { view, replica: replica?.session === session ? replica : null, reload };
}

function remember(answer: SessionAnswer | null): void {
  writeStored('session', answer?.state === 'connected' ? JSON.stringify(answer.session) : '');
}

function rememberedSession(): SessionView {
  const stored = readStored('session');
  if (!stored) {
    return { state: 'loading' };
  }
  const session: SessionInfo = JSON.parse(stored);
  return { state: 'connected', session };
}
