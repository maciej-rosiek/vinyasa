import type { OpenWorkspace, PullRequest, RecordKind, RecordTypes } from '@vinyasa/core';
import { createContext, useCallback, useContext, useMemo, useSyncExternalStore } from 'react';
import type { Replica } from './replica.ts';
import type { Store } from './store.ts';

export const ReplicaContext = createContext<Replica | null>(null);

export function useReplica(): Replica {
  const replica = useContext(ReplicaContext);
  if (!replica) {
    throw new Error('the replica is not ready');
  }
  return replica;
}

export function useStore(): Store {
  return useReplica().store;
}

export function useRecord<Kind extends RecordKind>(kind: Kind, id: string | null): RecordTypes[Kind] | undefined {
  const store = useStore();
  const subscribe = useCallback((listener: () => void) => (id === null ? () => {} : store.onRecord(kind, id, listener)), [store, kind, id]);
  return useSyncExternalStore(subscribe, () => (id === null ? undefined : store.get(kind, id)));
}

export function useWorkspaceOf(kind: RecordKind, id: string | null): OpenWorkspace | undefined {
  const replica = useReplica();
  useRecord(kind, id);
  return id === null ? undefined : replica.workspaceOf(kind, id);
}

export function usePullRequestsOf(taskId: string): readonly PullRequest[] {
  const store = useStore();
  const subscribe = useCallback((listener: () => void) => store.onPullRequestsOf(taskId, listener), [store, taskId]);
  return useSyncExternalStore(subscribe, () => store.pullRequestsOf(taskId));
}

export function useQuery<T>(kinds: readonly RecordKind[], compute: (store: Store) => T, dependencies: readonly unknown[]): T {
  const store = useStore();
  const kindKey = kinds.join(',');
  const subscribe = useCallback(
    (listener: () => void) => {
      const stops = kinds.map((kind) => store.onKind(kind, listener));
      return () => stops.forEach((stop) => stop());
    },
    [store, kindKey],
  );
  const version = useSyncExternalStore(subscribe, () => kinds.reduce((sum, kind) => sum + store.version(kind), 0));
  return useMemo(() => compute(store), [store, version, ...dependencies]);
}

export function useConnection(): Replica['status'] {
  const replica = useReplica();
  return useSyncExternalStore(replica.onStatus, () => replica.status);
}
