import { useEffect } from 'react';
import { useReplica } from '../replica/index.ts';

export function useFocus(projectId: string | null): void {
  const replica = useReplica();
  useEffect(() => {
    if (projectId !== null) {
      replica.focus([projectId]);
      return () => replica.focus([]);
    }
  }, [replica, projectId]);
}
