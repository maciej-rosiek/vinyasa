import type { ProviderConnection } from '../providers/port.ts';
import type { Replica } from './replica.ts';

export interface Reader {
  providerId: string;
  workspaceId: string;
  userId: string;
  replica: Replica;
  connection: ProviderConnection | null;
}

export interface Member extends Reader {
  connection: ProviderConnection;
}
