import type { Command, SessionAnswer, SessionInfo } from '@vinyasa/core';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, Replica, api, forgetLocalCopies } from './replica/index.ts';
import { showToast } from './ui/toasts.tsx';
import { readStored, writeStored } from './ui/storage.ts';

export type SessionView = { state: 'loading' } | { state: 'unreachable' } | SessionAnswer;

const STORED_SESSION = 'open-session';
const STORED_COPIES = 'local-copies';

const REFUSED_TITLE: Partial<Record<Command['type'], string>> = {
  createTask: 'The issue was not created',
  deleteTask: 'The issue was not deleted',
  addComment: 'The comment was not added',
  describeTask: 'The description was not saved',
  createProject: 'The project was not created',
  deleteProject: 'The project was not deleted',
};

export function useSession(): { view: SessionView; replica: Replica | null; reload(): Promise<void> } {
  const [view, setView] = useState<SessionView>(rememberedView);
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

  return { view, replica: replica?.session.person.id === session?.person.id ? replica : null, reload };
}

function remember(answer: SessionAnswer | null): void {
  const session = answer?.state === 'connected' ? answer.session : null;
  writeStored(STORED_SESSION, session === null ? '' : JSON.stringify(session));
  if (session === null) {
    return;
  }
  const before = storedSession(STORED_COPIES);
  if (before && before.person.id === session.person.id) {
    forgetLocalCopies(before, session);
  }
  writeStored(STORED_COPIES, JSON.stringify(session));
}

export async function signOut(): Promise<void> {
  await api.signOut();
  const session = storedSession(STORED_COPIES);
  if (session) {
    forgetLocalCopies(session, null);
  }
  writeStored(STORED_COPIES, '');
  remember(null);
}

function storedSession(key: string): SessionInfo | null {
  const stored = readStored(key);
  return stored ? JSON.parse(stored) : null;
}

function rememberedView(): SessionView {
  const session = storedSession(STORED_SESSION);
  return session ? { state: 'connected', session } : { state: 'loading' };
}
