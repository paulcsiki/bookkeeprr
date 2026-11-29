// Visual and stability checks for the home page. The website has no Playwright
// dependency of its own; run it with the web app's copy:
//   pnpm --filter @bookkeeprr/web exec playwright test --config ../website/tests/playwright.config.ts
// It serves the already built site (`pnpm --filter @bookkeeprr/website build` first).
import { defineConfig, devices } from './pw';
import path from 'node:path';

const PORT = Number(process.env.BK_SITE_PORT ?? 3311);
const SITE_DIR = path.resolve(import.meta.dirname, '..');

export default defineConfig({
  testDir: import.meta.dirname,
  testMatch: '**/*.visual.spec.ts',
  outputDir: path.join(import.meta.dirname, '__screenshots__', 'test-results'),
  timeout: 180_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    ...devices['Desktop Chrome'],
  },
  webServer: {
    command: `node_modules/.bin/next start -p ${PORT}`,
    cwd: SITE_DIR,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
