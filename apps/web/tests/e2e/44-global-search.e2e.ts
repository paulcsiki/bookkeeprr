/**
 * Global search palette e2e.
 *
 * Seeds two manga series (one with a romaji alternate title), then drives the
 * Cmd/Ctrl+K palette: opening, the empty-query sections, a title search with
 * keyboard navigation, an alternate-title match, filter cycling with Tab,
 * Esc clear-then-close, opening a series, and the Discover hand-off.
 *
 * Server surface under test: GET /api/library/search.
 */

import { test, expect, type Page } from '@playwright/test';
import { composeDownUp } from './fixtures/compose';
import { createFirstAdmin, signIn } from './helpers/auth';

test.describe.configure({ mode: 'serial', timeout: 180_000 });

const ADMIN = { username: 'admin', password: 'hunter22' };
let paletteId = 0;

test.beforeAll(async ({ browser }) => {
  composeDownUp();

  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await createFirstAdmin(page, ADMIN);
  await signIn(page, ADMIN.username, ADMIN.password);

  const profilesRes = await page.request.get('/api/quality-profiles');
  expect(profilesRes.ok()).toBe(true);
  const profiles = (await profilesRes.json()) as Array<{ id: number }>;
  const qualityProfileId = profiles[0]!.id;

  // No external ids, so the metadata-hydrate cron leaves the titles alone.
  const seeds = [
    {
      contentType: 'manga',
      titleEnglish: 'Palette Quartz Saga',
      titleRomaji: 'Paretto Kuootsu',
      status: 'releasing',
      rootPath: '/media/manga/Palette Quartz Saga',
      qualityProfileId,
    },
    {
      contentType: 'manga',
      titleEnglish: 'Quartz Harbor',
      status: 'releasing',
      rootPath: '/media/manga/Quartz Harbor',
      qualityProfileId,
    },
  ];
  for (const s of seeds) {
    const res = await page.request.post('/api/series', { data: s });
    expect(res.status(), await res.text()).toBeLessThan(400);
  }
  const search = await page.request.get('/api/library/search?q=palette');
  expect(search.ok()).toBe(true);
  const body = (await search.json()) as { series: Array<{ id: number }> };
  paletteId = body.series[0]!.id;
  await ctx.close();
});

function combobox(page: Page) {
  return page.getByRole('combobox', { name: 'Search your library' });
}

async function openPalette(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Search your library' }).click();
  await expect(page.getByTestId('global-search')).toBeVisible();
}

test.describe('Global search palette', () => {
  test('opens from Ctrl+K and shows Jump to and Actions', async ({ page }) => {
    await signIn(page, ADMIN.username, ADMIN.password);
    await page.goto('/library');
    await page.keyboard.press('Control+k');
    await expect(page.getByTestId('global-search')).toBeVisible();
    await expect(page.getByRole('group', { name: 'Jump to' })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Actions' })).toBeVisible();
  });

  test('finds series by title, ranks the prefix match first, and opens it', async ({ page }) => {
    await signIn(page, ADMIN.username, ADMIN.password);
    await page.goto('/dashboard');
    await openPalette(page);
    await combobox(page).fill('quartz');
    await expect(page.getByText('2 in your library')).toBeVisible();
    const options = page.getByRole('option');
    await expect(options.first()).toContainText('Quartz Harbor');
    await expect(options.first()).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowDown');
    await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true');
    await expect(combobox(page)).toHaveAttribute(
      'aria-activedescendant',
      (await options.nth(1).getAttribute('id'))!,
    );
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/library/${paletteId}$`));
  });

  test('matches an alternate title and says so', async ({ page }) => {
    await signIn(page, ADMIN.username, ADMIN.password);
    await page.goto('/library');
    await openPalette(page);
    await combobox(page).fill('kuootsu');
    await expect(page.getByRole('option').first()).toContainText('also known as Paretto Kuootsu');
  });

  test('Tab cycles filters; Esc clears then closes', async ({ page }) => {
    await signIn(page, ADMIN.username, ADMIN.password);
    await page.goto('/library');
    await openPalette(page);
    await combobox(page).fill('naming');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Series' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(page.getByRole('button', { name: 'Pages & actions' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByRole('option').first()).toContainText('Settings · Naming');
    await page.keyboard.press('Escape');
    await expect(combobox(page)).toHaveValue('');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('global-search')).toBeHidden();
  });

  test('hands off to Discover when nothing matches', async ({ page }) => {
    await signIn(page, ADMIN.username, ADMIN.password);
    await page.goto('/library');
    await openPalette(page);
    await combobox(page).fill('zzqx nothing');
    await expect(page.getByText(/Nothing in your library matches/)).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/discover\?q=zzqx(\+|%20)nothing/);
    await expect(page.getByPlaceholder(/AniList/)).toHaveValue('zzqx nothing');
  });
});
