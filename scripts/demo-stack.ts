import { DEMO_TOKEN, seedWorld, startColleagues, startFakeAsana } from '@vinyasa/fake-asana';
import type { World } from '@vinyasa/fake-asana';
import { readConfig, startServer } from '@vinyasa/server';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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
    }),
  );
  const stopColleagues = colleaguesEveryMs === null ? () => {} : startColleagues(world, colleaguesEveryMs);
  return {
    url,
    asanaUrl: asana.url,
    world,
    async close() {
      stopColleagues();
      await server.close();
      await asana.close();
      rmSync(dataDirectory, { recursive: true, force: true });
    },
  };
}
