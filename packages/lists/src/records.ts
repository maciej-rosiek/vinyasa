import type { PullRequest, RecordKind, RecordTypes, Task } from '@vinyasa/core';

export interface Records {
  get<Kind extends RecordKind>(kind: Kind, id: string): RecordTypes[Kind] | undefined;
  all<Kind extends RecordKind>(kind: Kind): RecordTypes[Kind][];
  tasksIn(projectId: string): Task[];
  childrenOf(parentId: string): Task[];
  pullRequestsOf(taskId: string): readonly PullRequest[];
}
