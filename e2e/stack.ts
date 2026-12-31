import { test as base } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { ProjectObject, TaskObject, World } from '@vinyasa/fake-asana';
import type { CodeWorld } from '@vinyasa/fake-github';
import { startDemoStack } from '../scripts/demo-stack.ts';

const FIRST_PORT = 5_100;

export interface Stack {
  url: string;
  world: World;
  code: CodeWorld;
  project: ProjectObject;
  taskIn(sectionName: string): TaskObject;
  sectionOf(task: TaskObject): string | undefined;
}

interface Fixtures {
  asanaLatencyMs: number;
  stack: Stack;
  app: Page;
}

export const test = base.extend<Fixtures>({
  asanaLatencyMs: [20, { option: true }],

  stack: async ({ asanaLatencyMs }, use, { parallelIndex }) => {
    const demo = await startDemoStack({
      port: FIRST_PORT + parallelIndex,
      taskCount: 280,
      latencyMs: asanaLatencyMs,
      colleaguesEveryMs: null,
    });
    const { world, code, url } = demo;
    const project = [...world.projects.values()].find(({ name }) => name === 'Web app');
    if (!project) {
      throw new Error('the seed has no project "Web app"');
    }
    await use({
      url,
      world,
      code,
      project,
      taskIn(sectionName) {
        const [taskId = ''] = project.sections.find(({ name }) => name === sectionName)?.taskIds ?? [];
        return world.task(taskId);
      },
      sectionOf: (task) => project.sections.find(({ taskIds }) => taskIds.includes(task.gid))?.name,
    });
    await demo.close();
  },

  app: async ({ page, stack }, use) => {
    await page.goto(stack.url);
    await page.getByRole('button', { name: 'Open the demo workspace' }).click();
    await page.getByRole('navigation', { name: 'Main' }).getByText(stack.project.name).click();
    await page.getByRole('row').first().waitFor();
    await use(page);
  },
});

export { expect } from '@playwright/test';

export function rowOf(page: Page, { gid }: TaskObject) {
  return page.locator(`[role=row][data-task-id="${gid}"]`);
}
