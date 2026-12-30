import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

const backend = existsSync('.env') ? 'apps/server/src/main.ts' : 'scripts/demo.ts';
const processes = [
  spawn('node', ['--watch', backend], { stdio: 'inherit' }),
  spawn('pnpm', ['exec', 'vp', 'dev', 'apps/web'], { stdio: 'inherit' }),
];

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => processes.forEach((child) => child.kill(signal)));
}
