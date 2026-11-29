/**
 * Suwayomi settings e2e: nav entry, failed connection test, persisted save,
 * and the links page when Suwayomi is not configured.
 */
import { test, expect } from '@playwright/test';
import { composeDownUp } from './fixtures/compose';
import { createFirstAdmin, signIn } from './helpers/auth';

test.describe.configure({ mode: 'serial', timeout: 180_000 });

const ADMIN = { username: 'admin', password: 'hunter22' };
const URL_UNREACHABLE = 'http://127.0.0.1:9';

test.beforeAll(async ({ browser }) => {
  composeDownUp();
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await createFirstAdmin(page, ADMIN);
  await ctx.close();
});

test.beforeEach(async ({ page }) => {
  await signIn(page, ADMIN.username, ADMIN.password);
});

test('nav lists Download clients and the page renders the Suwayomi card', async ({ page }) => {
  await page.goto('/settings/download-clients');
  await expect(page.getByRole('link', { name: 'Download clients', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Download clients', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Suwayomi', exact: true })).toBeVisible();
  await expect(page.locator('#suwayomi-url')).toBeVisible();
});

test('testing an unreachable server shows an error without crashing', async ({ page }) => {
  await page.goto('/settings/download-clients');
  await page.locator('#suwayomi-url').fill(URL_UNREACHABLE);
  await page.locator('#suwayomi').getByRole('button', { name: 'Test connection' }).click();
  await expect(page.getByRole('alert').filter({ hasText: /\S/ }).first()).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.locator('#suwayomi-url')).toHaveValue(URL_UNREACHABLE);
});

test('saving disabled persists the URL across a reload', async ({ page }) => {
  await page.goto('/settings/download-clients');
  await page.locator('#suwayomi-url').fill(URL_UNREACHABLE);
  await page
    .locator('#suwayomi')
    .getByRole('button', { name: 'Save changes', exact: true })
    .click();
  await expect(page.getByText('Saved', { exact: true }).first()).toBeVisible({ timeout: 10_000 });
  await page.reload();
  await expect(page.locator('#suwayomi-url')).toHaveValue(URL_UNREACHABLE);
});

test('links page asks to set up Suwayomi when it is not enabled', async ({ page }) => {
  await page.goto('/settings/suwayomi/links');
  await expect(page.getByText('Set up Suwayomi first')).toBeVisible({ timeout: 15_000 });
});
