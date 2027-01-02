import { createServer } from 'node:net';

const FIRST_PORT_BELOW_THE_RANDOM_ONES = 20_000;
const PORTS_PER_WORKER = 200;
const WORKERS = 60;

const worker = Number(process.env['VITEST_POOL_ID'] ?? 0) % WORKERS;
let used = 0;

export async function freePort(): Promise<string> {
  while (used < PORTS_PER_WORKER) {
    const port = FIRST_PORT_BELOW_THE_RANDOM_ONES + worker * PORTS_PER_WORKER + used;
    used += 1;
    if (await isFree(port)) {
      return String(port);
    }
  }
  throw new Error('the worker has no free port left');
}

function isFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer();
    server.once('error', () => resolve(false));
    server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
  });
}
