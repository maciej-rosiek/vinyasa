import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

const backend = existsSync('.env') ? 'apps/server/src/main.ts' : 'scripts/demo.ts';
const processes = [
  spawn('bun', ['--watch', backend], { stdio: 'inherit' }),
  spawn('bunx', ['vp', 'dev', 'apps/web'], { stdio: 'inherit' }),
];

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => processes.forEach((child) => child.kill(signal)));
}
