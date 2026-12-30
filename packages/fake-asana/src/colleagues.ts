import { COMMENTS } from './seed-content.ts';
import type { World } from './world.ts';

export function startColleagues(world: World, everyMs: number): () => void {
  const [, ...colleagues] = [...world.users.keys()];
  const timer = setInterval(() => {
    const colleague = randomOf(colleagues);
    const project = randomOf([...world.projects.values()]);
    const open = project?.sections.flatMap(({ taskIds }) => taskIds).filter((taskId) => !world.task(taskId).completed) ?? [];
    const taskId = randomOf(open.slice(0, 40));
    if (colleague === undefined || !project || taskId === undefined) {
      return;
    }
    const chance = Math.random();
    if (chance < 0.5) {
      const section = randomOf(project.sections.slice(0, -1));
      world.addToProject(colleague, taskId, project.gid, section?.gid);
    } else if (chance < 0.75) {
      world.updateTask(colleague, taskId, { assigneeId: colleague });
    } else {
      world.addComment(colleague, taskId, `<body>${randomOf(COMMENTS) ?? ''}</body>`);
    }
  }, everyMs);
  timer.unref();
  return () => clearInterval(timer);
}

function randomOf<T>(items: readonly T[]): T | undefined {
  return items[Math.floor(Math.random() * items.length)];
}
