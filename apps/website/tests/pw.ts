// The website has no Playwright dependency; load the web app's copy (the same
// instance the CLI runs from) so config and spec share one `@playwright/test`.
import { createRequire } from 'node:module';
import type * as PlaywrightTest from '@playwright/test';

const require = createRequire(new URL('../../web/package.json', import.meta.url));
const pw = require('@playwright/test') as typeof PlaywrightTest;

export const { test, expect, defineConfig, devices } = pw;
export type { Browser, Page } from '@playwright/test';
