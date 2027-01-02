import { HOME } from '@vinyasa/core';
import type { Auth } from './auth/index.ts';
import type { SyncEngine } from './sync/index.ts';

const CHECKS_PER_INTERVAL = 12;

export interface SignInCheckOptions {
  auth: Auth;
  engine: SyncEngine;
}

export function startSignInChecks({ auth, engine }: SignInCheckOptions, intervalMs: number): { stop(): Promise<void> } {
  const { signIns, sessions, people } = auth;
  let running: Promise<void> | null = null;

  async function signOut(personId: string): Promise<void> {
    await sessions.endAllOf(personId);
    for (const { providerId, userId, workspaceId } of await people.openWorkspaces(personId)) {
      engine.disconnect(providerId, userId, workspaceId);
    }
    engine.disconnect(HOME, personId);
  }

  async function check(): Promise<void> {
    try {
      for (const personId of await signIns.recheck(intervalMs)) {
        await signOut(personId);
      }
    } catch (error) {
      console.warn('the sign-ins could not be checked', error);
    }
  }

  const timer = setInterval(() => {
    running ??= check().finally(() => {
      running = null;
    });
  }, intervalMs / CHECKS_PER_INTERVAL);

  return {
    async stop() {
      clearInterval(timer);
      await running;
    },
  };
}
