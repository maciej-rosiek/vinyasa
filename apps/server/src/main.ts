import { existsSync } from 'node:fs';
import { readConfig, startServer } from './index.ts';

if (existsSync('.env')) {
  process.loadEnvFile('.env');
}

const config = readConfig(process.env);
const server = await startServer(config);
console.log(`Vinyasa listens on http://${config.address}:${server.port}, open ${config.origin}`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void server.close().then(() => process.exit(0));
  });
}
