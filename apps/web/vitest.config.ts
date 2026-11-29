import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  esbuild: {
    jsx: 'automatic',
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  test: {
    setupFiles: ['./tests/setup.ts'],
    // Node 25+ defines its own global `localStorage` (Web Storage), which is
    // `undefined` without --localstorage-file. Vitest's jsdom environment
    // keeps a global Node already has, so jsdom tests saw no localStorage.
    // Turn Node's off so jsdom's is used. See docs/dependency-notes.md.
    execArgv: ['--no-experimental-webstorage'],
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
          exclude: ['tests/integration/**', 'tests/e2e/**'],
          environment: 'node',
          // Above the 10 s async-wait default in tests/setup.ts, so a slow CI
          // render fails on its assertion, not on the 5 s test timeout.
          testTimeout: 20000,
        },
      },
      {
        extends: true,
        test: {
          name: 'integration',
          include: ['tests/integration/**/*.test.ts'],
          environment: 'node',
          testTimeout: 15000,
        },
      },
    ],
  },
});
