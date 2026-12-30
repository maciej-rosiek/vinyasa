import type { ProviderConnection } from '../providers/port.ts';
import type { Replica } from './replica.ts';

export interface Member {
  providerId: string;
  workspaceId: string;
  userId: string;
  replica: Replica;
  connection: ProviderConnection;
}
