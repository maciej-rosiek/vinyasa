import { BUILT_IN_PROVIDER } from '@vinyasa/core';
import type { Database } from '../../storage/index.ts';
import type { Provider } from '../port.ts';
import { ProviderError } from '../port.ts';
import { builtInConnection } from './connection.ts';
import { FileStore } from './files.ts';
import { taskLinksOf } from './task-links.ts';
import { OwnWorkspaces } from './workspaces.ts';

export type { OwnWorkspaces } from './workspaces.ts';

export interface BuiltInProviderOptions {
  database: Database;
  dataDirectory: string;
  origin: string;
}

export function builtInProvider({ database, dataDirectory, origin }: BuiltInProviderOptions): {
  provider: Provider;
  workspaces: OwnWorkspaces;
} {
  const files = new FileStore(dataDirectory);
  const workspaces = new OwnWorkspaces(database, files);
  return {
    workspaces,
    provider: {
      id: BUILT_IN_PROVIDER,
      name: 'Vinyasa',
      isBuiltIn: true,
      token: null,
      oauth: null,
      receiveWebhook: () => ({ status: 401, headers: {}, secret: null, changed: false }),
      taskIdsIn: taskLinksOf(origin),
      connect(credentials) {
        if (credentials.kind !== 'token') {
          throw new ProviderError('unauthorized', 'The account of a built-in workspace is not valid');
        }
        return builtInConnection({ database, workspaces, files, personId: credentials.token });
      },
    },
  };
}
