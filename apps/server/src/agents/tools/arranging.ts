import type { Command, Task } from '@vinyasa/core';
import { insertionsOf, positionIn, primaryProjectId, sortedChildren, statusOf } from '@vinyasa/lists';
import type { Neighbors } from '@vinyasa/lists';
import { z } from 'zod';
import { problemOf } from './results.ts';
import { ToolProblem } from './workbench.ts';
import type { Workbench } from './workbench.ts';
import { issueReference, projectReference } from './reading.ts';

export const moveInput = z.object({
  issues: z.array(issueReference).min(1).max(50).describe('The issues to move. They end up next to each other, in this order'),
  parent: issueReference.optional().describe('Make them sub-issues of this issue'),
  makeTopLevel: z.boolean().default(false).describe('Take them out of their parent'),
  project: projectReference.optional().describe('Put them into this project. They also stay in their other projects'),
  status: z.string().optional().describe('The status in the project, by name'),
  before: issueReference.optional().describe('Put them directly above this issue'),
  after: issueReference.optional().describe('Put them directly below this issue'),
  position: z.enum(['top', 'bottom']).optional().describe('Put them at the start or the end of the status or of the sub-issues'),
});

type MoveInput = z.output<typeof moveInput>;

export type Place = { kind: 'edge'; edge: 'top' | 'bottom' } | { kind: 'beside'; neighbor: Task; edge: 'above' | 'below' };

export async function moveIssues(bench: Workbench, input: MoveInput): Promise<string[]> {
  const place = await placeOf(bench, input);
  const neighbor = place?.kind === 'beside' ? place.neighbor : null;
  const tasks = await bench.tasks(input.issues);
  if (neighbor && tasks.some(({ id }) => id === neighbor.id)) {
    throw new ToolProblem('An issue cannot be placed next to itself. Leave it out of the issues to move');
  }
  if (input.makeTopLevel && input.parent !== undefined) {
    throw new ToolProblem('Choose only one of parent and makeTopLevel');
  }
  if (input.makeTopLevel) {
    for (const task of tasks.filter(({ parentId }) => parentId !== null)) {
      await bench.run(
        { type: 'placeSubIssue', taskId: task.id, parentId: null, beforeId: null, afterId: null },
        'took it out of its parent',
        task,
      );
    }
    await bench.records.refresh();
  }
  const parentId = input.parent === undefined ? null : (await bench.task(input.parent)).id;
  if (input.project !== undefined || input.status !== undefined) {
    await placeInProject(bench, tasks, input, parentId === null ? place : null);
  }
  if (parentId !== null) {
    await placeBelowParent(bench, tasks, parentId, place ?? { kind: 'edge', edge: 'bottom' });
  } else if (place && input.project === undefined && input.status === undefined) {
    await reorder(bench, tasks, place);
  } else if (!place && !input.makeTopLevel && input.project === undefined && input.status === undefined) {
    throw new ToolProblem('Say where to: parent, makeTopLevel, project, status, before, after or position');
  }
  return tasks.map(({ id }) => id);
}

async function placeOf(bench: Workbench, { before, after, position }: MoveInput): Promise<Place | null> {
  if ([before, after, position].filter((choice) => choice !== undefined).length > 1) {
    throw new ToolProblem('Choose only one of before, after and position');
  }
  if (before !== undefined) {
    return { kind: 'beside', neighbor: await bench.task(before), edge: 'above' };
  }
  if (after !== undefined) {
    return { kind: 'beside', neighbor: await bench.task(after), edge: 'below' };
  }
  return position === undefined ? null : { kind: 'edge', edge: position };
}

async function reorder(bench: Workbench, tasks: Task[], place: Place): Promise<void> {
  const reference = place.kind === 'beside' ? place.neighbor : tasks[0];
  if (!reference) {
    return;
  }
  const projectId = primaryProjectId(reference);
  const isAmongSubIssues =
    reference.parentId !== null && (projectId === null || tasks.every(({ parentId }) => parentId === reference.parentId));
  if (isAmongSubIssues && reference.parentId !== null) {
    if (place.kind === 'edge' && tasks.some(({ parentId }) => parentId !== reference.parentId)) {
      throw new ToolProblem('These issues have different parents. Say which parent they should have');
    }
    return placeBelowParent(bench, tasks, reference.parentId, place);
  }
  const sharedProjectId = tasks.every((task) => isIn(task, projectId)) ? projectId : null;
  if (sharedProjectId === null) {
    throw new ToolProblem('These issues have no project in common. Say the project or the parent to move them to');
  }
  await bench.project(sharedProjectId);
  return placeInStatuses(bench, tasks, sharedProjectId, null, place);
}

async function placeInProject(bench: Workbench, tasks: Task[], input: MoveInput, place: Place | null): Promise<void> {
  const projectIds = new Set(tasks.map(primaryProjectId));
  const [onlyProjectId = null] = projectIds;
  if (input.project === undefined && projectIds.size > 1) {
    throw new ToolProblem('These issues are in different projects. Say which project the status belongs to');
  }
  const project = input.project !== undefined || onlyProjectId !== null ? await bench.project(input.project ?? onlyProjectId ?? '') : null;
  const statusId = input.status === undefined ? null : bench.status(project?.id ?? null, input.status).id;
  if (!project) {
    for (const task of tasks) {
      const command = {
        type: 'placeTask',
        taskId: task.id,
        projectId: null,
        statusId: statusId ?? '',
        beforeId: null,
        afterId: null,
      } as const;
      await bench.run(command, 'changed the status to', task, input.status);
    }
    return;
  }
  for (const task of tasks.filter((candidate) => !isIn(candidate, project.id))) {
    await bench.run({ type: 'addToProject', taskId: task.id, projectId: project.id, statusId }, 'added it to', task, project.name);
  }
  await bench.records.refresh();
  if (statusId !== null || place !== null) {
    await placeInStatuses(bench, tasks, project.id, statusId, place);
  }
}

async function placeInStatuses(
  bench: Workbench,
  tasks: Task[],
  projectId: string,
  wantedStatusId: string | null,
  place: Place | null,
): Promise<void> {
  const { records } = bench;
  if (place?.kind === 'beside' && !isIn(place.neighbor, projectId)) {
    throw new ToolProblem(`"${place.neighbor.title}" is not in this project`);
  }
  const neighborStatusId = place?.kind === 'beside' ? statusOf(place.neighbor, projectId).id : null;
  if (wantedStatusId !== null && neighborStatusId !== null && wantedStatusId !== neighborStatusId) {
    throw new ToolProblem('The issue to place them next to has another status. Leave out the status, or choose another issue');
  }
  const current = tasks.map(({ id }) => records.get('task', id)).filter((task) => task !== undefined);
  const statusIdOf = (task: Task) => wantedStatusId ?? neighborStatusId ?? statusOf(task, projectId).id;
  for (const [statusId, own] of Map.groupBy(current, statusIdOf)) {
    const isPlaced = place !== null || own.length > 1;
    const column = records
      .tasksIn(projectId)
      .filter((task) => statusOf(task, projectId).id === statusId)
      .toSorted((left, right) => positionIn(left, projectId) - positionIn(right, projectId))
      .map(({ id }) => id);
    const neighbors = isPlaced ? neighborsAt(column, own, place ?? { kind: 'edge', edge: 'top' }) : { beforeId: null, afterId: null };
    const statusName = records.get('project', projectId)?.statuses.find(({ id }) => id === statusId)?.name ?? 'its status';
    await insert(
      bench,
      own,
      neighbors,
      (taskId, next) => ({ type: 'placeTask', taskId, projectId, statusId, ...next }),
      'moved it in',
      statusName,
    );
  }
}

async function placeBelowParent(bench: Workbench, tasks: Task[], parentId: string, place: Place): Promise<void> {
  const { records, engine, member } = bench;
  const parent = await bench.task(parentId);
  if (tasks.some(({ id }) => bench.isDescendant(parent, id))) {
    throw new ToolProblem('An issue cannot be below itself');
  }
  if (place.kind === 'beside' && place.neighbor.parentId !== parentId) {
    throw new ToolProblem(`"${place.neighbor.title}" is not a sub-issue of "${parent.title}"`);
  }
  await engine.loadSubIssues(member, [parentId]);
  await records.refresh();
  const siblings = sortedChildren(records, parentId).map(({ id }) => id);
  const command = (taskId: string, next: Neighbors): Command => ({ type: 'placeSubIssue', taskId, parentId, ...next });
  await insert(bench, tasks, neighborsAt(siblings, tasks, place), command, 'moved it below', `"${parent.title}"`);
}

async function insert(
  bench: Workbench,
  tasks: Task[],
  neighbors: Neighbors,
  command: (taskId: string, neighbors: Neighbors) => Command,
  action: string,
  object: string,
): Promise<void> {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const ids = tasks.map(({ id }) => id);
  const failed: string[] = [];
  for (const { id, beforeId, afterId } of insertionsOf(ids, neighbors)) {
    const task = byId.get(id);
    if (task) {
      try {
        await bench.run(command(id, { beforeId, afterId }), action, task, object);
      } catch (error) {
        failed.push(`"${task.title}": ${problemOf(error)}`);
      }
    }
  }
  if (failed.length > 0) {
    throw new ToolProblem(`${tasks.length - failed.length} of ${tasks.length} issues were moved. ${failed.join('. ')}`);
  }
}

export function neighborsAt(ids: readonly string[], moved: readonly Pick<Task, 'id'>[], place: Place): Neighbors {
  const movedIds = new Set(moved.map(({ id }) => id));
  const others = ids.filter((id) => !movedIds.has(id));
  if (place.kind === 'edge') {
    return place.edge === 'top' ? { beforeId: others[0] ?? null, afterId: null } : { beforeId: null, afterId: others.at(-1) ?? null };
  }
  const index = others.indexOf(place.neighbor.id) + (place.edge === 'below' ? 1 : 0);
  return { afterId: others[index - 1] ?? null, beforeId: others[index] ?? null };
}

function isIn({ placements }: Task, projectId: string | null): boolean {
  return placements.some((placement) => placement.projectId === projectId);
}
