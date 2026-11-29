import { test, expect } from '@playwright/test';
import { composeDownUp } from './fixtures/compose';

test.describe.configure({ timeout: 120_000 });
test.beforeAll(async () => {
  composeDownUp();
});

test.describe('First-run wizard', () => {
  test('initial visit redirects to /first-run', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/first-run/);
  });

  test('a short password keeps Continue disabled and says why', async ({ page }) => {
    await page.goto('/first-run');
    await page.getByRole('button', { name: /^Get started/i }).click();
    await page.locator('#admin-email').fill('admin@example.com');
    await page.locator('#admin-password').fill('short');
    await page.locator('#admin-confirm').fill('short');
    await expect(page.getByRole('button', { name: /^Continue/i })).toBeDisabled();
    await expect(page.getByTestId('blocked-reason')).toHaveText(
      'Use at least 8 characters for the password',
    );
    await expect(page.getByRole('heading', { name: 'Create your admin account' })).toBeVisible();
  });

  test('creates the first admin and advances to Storage', async ({ page, context }) => {
    await page.goto('/first-run');
    await page.getByRole('button', { name: /^Get started/i }).click();
    await page.locator('#admin-email').fill('admin@example.com');
    await page.locator('#admin-password').fill('hunter22');
    await page.locator('#admin-confirm').fill('hunter22');
    await page.getByRole('button', { name: /^Continue/i }).click();
    await page.getByRole('heading', { name: 'Where your files live' }).waitFor({ timeout: 15_000 });
    const cookies = await context.cookies();
    expect(cookies.find((c) => c.name === 'bookkeeprr_session')).toBeDefined();
  });

  test('/api/health reachable without auth', async ({ request }) => {
    const r = await request.get('/api/health');
    expect(r.ok()).toBe(true);
  });
});
