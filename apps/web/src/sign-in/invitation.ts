import type { InvitationPreview } from '@vinyasa/core';
import { useEffect, useState } from 'react';
import { ApiError, api } from '../replica/index.ts';
import { readStored, writeStored } from '../ui/storage.ts';

const STORED_INVITATION = 'invitation';
const JOIN_PATH = '/join';

export type OpenedInvitation =
  | { state: 'reading'; token: string }
  | { state: 'valid'; token: string; preview: InvitationPreview }
  | { state: 'refused'; token: string; message: string };

export function useInvitation(): { invitation: OpenedInvitation | null; forget(): void } {
  const [invitation, setInvitation] = useState<OpenedInvitation | null>(takeInvitation);
  const token = invitation?.token;
  useEffect(() => {
    if (token === undefined) {
      return;
    }
    let isCurrent = true;
    const show = (next: OpenedInvitation) => isCurrent && setInvitation(next);
    api.invitation(token).then(
      (preview) => show({ state: 'valid', token, preview }),
      (error: unknown) =>
        show({ state: 'refused', token, message: error instanceof ApiError ? error.message : 'The server does not answer' }),
    );
    return () => {
      isCurrent = false;
    };
  }, [token]);
  return {
    invitation,
    forget() {
      writeStored(STORED_INVITATION, '');
      setInvitation(null);
    },
  };
}

function takeInvitation(): OpenedInvitation | null {
  if (location.pathname === JOIN_PATH) {
    writeStored(STORED_INVITATION, location.hash.slice(1));
    history.replaceState(null, '', '/');
  }
  const token = readStored(STORED_INVITATION);
  return token ? { state: 'reading', token } : null;
}
