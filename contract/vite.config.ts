import { defineConfig } from 'vite-plus';

export default defineConfig({
  test: { include: ['*.test.ts'], environment: 'node', testTimeout: 60_000 },
});
