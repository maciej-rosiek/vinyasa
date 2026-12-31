import type { CodeUser } from '@vinyasa/core';
import { useReplica } from '../replica/index.ts';

export function useCodeAccount(): CodeUser | null {
  return useReplica().session.codeHost?.account ?? null;
}

export function useHasPullRequests(): boolean {
  return useCodeAccount() !== null;
}
