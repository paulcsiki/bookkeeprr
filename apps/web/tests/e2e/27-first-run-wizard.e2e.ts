import { test, expect, type Page } from '@playwright/test';
import { composeDownUp } from './fixtures/compose';

test.describe.configure({ timeout: 180_000 });

test.beforeAll(async () => {
  composeDownUp();
});

/**
 * The e2e container sets BOOKKEEPRR_MEDIA_ROOT=/media on a tmpfs and runs as
 * root, so the library folder is always writable and read-only in the wizard.
 * To see the blocked state, rewrite the server-rendered paths in the /first-run
 * document so the page hydrates with the library folder reported missing.
 */
async function reportLibraryMissing(page: Page): Promise<void> {
  await page.route('**/first-run', async (route) => {
    if (route.request().resourceType() !== 'document') return route.continue();
    const res = await route.fetch();
    const html = await res.text();
    // Plain and escaped (inside the flight payload) JSON forms.
    const patched = html.replace(
      /("?mediaRoot\\?"?\s*:\s*\{\s*\\?"path\\?"\s*:\s*\\?"\/media\\?"\s*,\s*\\?"status\\?"\s*:\s*\\?")writable/g,
      '$1missing',
    );
    expect(patched, 'the /first-run document carries the media root status').not.toBe(html);
    await route.fulfill({ response: res, body: patched });
  });
}

test.describe.serial('First-run wizard - full walk', () => {
  test('Welcome to Launch to all set', async ({ page }) => {
    await page.goto('/first-run');

    // --- Welcome ---
    await expect(page.getByRole('heading', { name: "Let's set up your library" })).toBeVisible();
    await page.getByRole('button', { name: /^Get started/i }).click();

    // --- Your account ---
    await expect(page.getByTestId('blocked-reason')).toHaveText('Enter your email');
    await page.locator('#admin-email').fill('admin@example.com');
    await page.locator('#admin-password').fill('hunter22');
    await page.locator('#admin-confirm').fill('hunter22');
    await page.getByRole('button', { name: /^Continue/i }).click();

    // --- Storage ---
    await page.getByRole('heading', { name: 'Where your files live' }).waitFor({ timeout: 15_000 });
    await expect(page.getByText('Set by BOOKKEEPRR_MEDIA_ROOT.')).toBeVisible();
    await expect(page.getByLabel('Writable')).toHaveCount(5);

    // A finished step is reachable from the step list and read-only.
    const rail = page.getByRole('list', { name: 'Setup steps' });
    await rail.getByRole('button', { name: /Your account/ }).click();
    await expect(page.getByText('Admin account created')).toBeVisible();
    await page.getByRole('button', { name: /^Continue/i }).click();
    await page.getByRole('button', { name: /^Continue/i }).click();

    // --- Downloads ---
    await page.getByRole('heading', { name: 'Connect a download client' }).waitFor();
    await expect(page.getByTestId('blocked-reason')).toHaveText(
      'Connect at least one download client',
    );
    await page.locator('#host').fill('qbittorrent');
    await page.locator('#port').fill('8080');
    await page.locator('#username').fill('admin');
    await page.locator('#password').fill('adminadmin');
    await page.getByRole('button', { name: /^Save$/i }).click();
    const cont = page.getByRole('button', { name: /^Continue/i });
    await expect(cont).toBeEnabled({ timeout: 10_000 });
    await cont.click();

    // --- Launch ---
    await page.getByRole('heading', { name: 'Ready to launch' }).waitFor();
    await expect(page.getByText('qbittorrent:8080 - saved')).toBeVisible();
    await expect(page.getByText('Not set up - optional')).toBeVisible();
    await page.getByRole('button', { name: /Launch bookkeeprr/i }).click();

    // --- All set ---
    await expect(page.getByRole('heading', { name: "You're all set, admin" })).toBeVisible({
      timeout: 15_000,
    });
    for (const cta of ['Open Discover', 'Import from disk', 'Connect a phone', 'Metadata sources'])
      await expect(page.getByText(cta)).toBeVisible();

    const status = await page.request.get('/api/first-run/status');
    expect(((await status.json()) as { complete: boolean }).complete).toBe(true);

    await page.getByRole('link', { name: /Go to the dashboard/i }).click();
    await page.waitForURL((url) => !url.pathname.startsWith('/first-run'), { timeout: 15_000 });
  });

  test('/first-run redirects away once setup is complete', async ({ page }) => {
    await page.goto('/login');
    await page.locator('#username').fill('admin@example.com');
    await page.locator('#password').fill('hunter22');
    await page.getByRole('button', { name: /^Sign in$/i }).click();
    await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 15_000 });
    await page.goto('/first-run');
    await expect(page).not.toHaveURL(/\/first-run/);
  });
});

test.describe('First-run wizard - blocked Storage', () => {
  test.beforeAll(async () => {
    composeDownUp();
  });

  test('an unusable library folder blocks Continue and says why', async ({ page }) => {
    await page.goto('/first-run');
    await page.getByRole('button', { name: /^Get started/i }).click();
    await page.locator('#admin-email').fill('admin@example.com');
    await page.locator('#admin-password').fill('hunter22');
    await page.locator('#admin-confirm').fill('hunter22');
    await page.getByRole('button', { name: /^Continue/i }).click();
    await page.getByRole('heading', { name: 'Where your files live' }).waitFor({ timeout: 15_000 });

    // Reload: an admin now exists, so the wizard reopens on Storage.
    await reportLibraryMissing(page);
    await page.reload();
    await page.getByRole('heading', { name: 'Where your files live' }).waitFor();
    await expect(page.getByRole('button', { name: /^Continue/i })).toBeDisabled();
    await expect(page.getByTestId('blocked-reason')).toHaveText(
      'The library folder needs to be writable',
    );
    await expect(page.getByText("/media doesn't exist.", { exact: false })).toBeVisible();
    await expect(page.getByLabel('Not writable')).toHaveCount(5);
  });
});
