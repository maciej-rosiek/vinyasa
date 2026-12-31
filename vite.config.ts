import { defineConfig } from 'vite-plus';

export default defineConfig({
  fmt: {
    ignorePatterns: [
      '**/dist/**',
      'apps/docs/.vitepress/cache/**',
      'data/**',
      '**/node_modules/**',
      '**/*.md',
      'packages/fake-asana/spec/**',
    ],
    singleQuote: true,
    semi: true,
    printWidth: 140,
  },
  lint: {
    ignorePatterns: ['**/dist/**', 'apps/docs/.vitepress/cache/**'],
  },
  test: {
    include: ['apps/**/*.test.ts', 'packages/**/*.test.ts'],
    environment: 'node',
  },
});
