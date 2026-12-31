import { DEMO_TOKEN, seedWorld, startColleagues, startFakeAsana } from '@vinyasa/fake-asana';
import type { World } from '@vinyasa/fake-asana';
import { seedCode, startFakeGitHub } from '@vinyasa/fake-github';
import type { CodeWorld } from '@vinyasa/fake-github';
import { readConfig, startServer } from '@vinyasa/server';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ISSUES_WITH_CODE = 36;
const SECTIONS_WITH_CODE = ['In Progress', 'In Review', 'Done'];
const CODE_HOST_WEBHOOK_SECRET = 'demo-webhook-secret';

export interface DemoStackOptions {
  port: number;
  taskCount?: number;
  latencyMs?: number;
  colleaguesEveryMs?: number | null;
}

export interface DemoStack {
  url: string;
  asanaUrl: string;
  world: World;
  code: CodeWorld;
  close(): Promise<void>;
}

export async function startDemoStack({
  port,
  taskCount = 2_000,
  latencyMs = 120,
  colleaguesEveryMs = 6_000,
}: DemoStackOptions): Promise<DemoStack> {
  const world = seedWorld({ taskCount });
  const asana = await startFakeAsana({ world, latencyMs });
  const code = seedCodeOf(world);
  const gitHub = await startFakeGitHub({ world: code, latencyMs });
  const dataDirectory = mkdtempSync(join(tmpdir(), 'vinyasa-demo-'));
  const url = `http://localhost:${port}`;
  const server = await startServer(
    readConfig({
      PORT: String(port),
      ORIGIN: url,
      DATA: dataDirectory,
      ASANA_URL: asana.url,
      WEBHOOKS: '1',
      AGENTS: 'oauth,tokens',
      DEMO_TOKEN,
      GITHUB_URL: gitHub.url,
      GITHUB_APP_ID: 'demo',
      GITHUB_APP_SECRET: 'demo',
      GITHUB_APP_WEBHOOK_SECRET: CODE_HOST_WEBHOOK_SECRET,
    }),
  );
  gitHub.sendWebhooksTo(`${url}/api/code-host/webhook`, CODE_HOST_WEBHOOK_SECRET);
  const stopColleagues = colleaguesEveryMs === null ? () => {} : startColleagues(world, colleaguesEveryMs);
  return {
    url,
    asanaUrl: asana.url,
    world,
    code,
    async close() {
      stopColleagues();
      await server.close();
      await asana.close();
      await gitHub.close();
      rmSync(dataDirectory, { recursive: true, force: true });
    },
  };
}

function seedCodeOf(world: World): CodeWorld {
  const sections = [...world.projects.values()].map(({ sections: all }) => all.filter(({ name }) => SECTIONS_WITH_CODE.includes(name)));
  const perSection = Math.ceil(ISSUES_WITH_CODE / sections.flat().length);
  const taskIds = sections.flat().flatMap((section) => section.taskIds.slice(0, perSection));
  return seedCode({
    people: [...world.users.values()].map(({ name }) => name),
    issues: taskIds.map((id) => ({ title: world.task(id).name, url: `https://app.asana.com/0/0/${id}` })),
  });
}
