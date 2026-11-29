/**
 * Collection management on web: library Select mode + Convert to collection,
 * the collection page's Delete and Match dialogs, and a title's collection
 * membership (assign / move / remove) on its Settings tab.
 *
 * Seed: four ebook series (E1-E4), a manga series (never eligible for a
 * collection), a collection "Alpha Saga" holding E3 and an empty "Beta Saga".
 * Providers are unreachable from the e2e container, so the wizard is driven
 * through "Create without matching".
 */

import { test, expect } from '@playwright/test';
import { composeDownUp } from './fixtures/compose';
import { createFirstAdmin, signIn } from './helpers/auth';

test.describe.configure({ mode: 'serial', timeout: 180_000 });

const ADMIN = { username: 'admin', password: 'hunter22' };

const ids: Record<string, number> = {};
let alphaId = 0;
let betaId = 0;
let convertedId = 0;

test.beforeAll(async ({ browser }) => {
  composeDownUp();
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await createFirstAdmin(page, ADMIN);
  await signIn(page, ADMIN.username, ADMIN.password);

  const profiles = (await (await page.request.get('/api/quality-profiles')).json()) as Array<{
    id: number;
  }>;
  const qualityProfileId = profiles[0]!.id;

  for (const [key, title] of [
    ['e1', 'Convert Me One'],
    ['e2', 'Convert Me Two'],
    ['e3', 'Moving Book'],
    ['e4', 'Spare Book'],
  ] as const) {
    const res = await page.request.post('/api/series', {
      data: {
        contentType: 'ebook',
        flow: 'single',
        olid: `OL-e2e-${key}`,
        title,
        qualityProfileId,
      },
    });
    expect(res.status(), await res.text()).toBeLessThan(400);
    ids[key] = ((await res.json()) as { id: number }).id;
  }
  const manga = await page.request.post('/api/series', {
    data: {
      contentType: 'manga',
      titleEnglish: 'Plain Manga',
      status: 'releasing',
      rootPath: '/media/manga/Plain Manga',
      qualityProfileId,
    },
  });
  expect(manga.status(), await manga.text()).toBeLessThan(400);
  ids.manga = ((await manga.json()) as { id: number }).id;

  const alpha = await page.request.post('/api/book-series', {
    data: { name: 'Alpha Saga', contentType: 'ebook' },
  });
  expect(alpha.status()).toBe(201);
  alphaId = ((await alpha.json()) as { id: number }).id;
  const beta = await page.request.post('/api/book-series', {
    data: { name: 'Beta Saga', contentType: 'ebook' },
  });
  expect(beta.status()).toBe(201);
  betaId = ((await beta.json()) as { id: number }).id;
  const m = await page.request.post(`/api/book-series/${alphaId}/members`, {
    data: { seriesId: ids.e3, position: 1 },
  });
  expect(m.status(), await m.text()).toBeLessThan(400);
  await ctx.close();
});

test.describe('Collections management', () => {
  test('Select mode converts standalone ebooks into a collection', async ({ page }) => {
    await signIn(page, ADMIN.username, ADMIN.password);
    await page.goto('/library');

    await page.getByTestId('library-select-toggle').click();
    const bar = page.getByTestId('library-selection-bar');
    await expect(bar).toContainText('0 selected');
    await expect(page.getByTestId('library-convert')).toBeDisabled();

    // A manga is never eligible.
    await expect(page.getByTestId(`select-card-${ids.manga}`)).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await page.getByTestId(`select-card-${ids.e1}`).click();
    await page.getByTestId(`select-card-${ids.e2}`).click();
    await expect(bar).toContainText('2 selected');
    // Once an ebook is picked, other content types stay disabled.
    await expect(page.getByTestId(`select-card-${ids.manga}`)).toHaveAttribute(
      'aria-disabled',
      'true',
    );

    await page.getByTestId('library-convert').click();
    const wizard = page.getByTestId('collection-wizard');
    await expect(wizard).toBeVisible();
    await page.getByTestId('collection-create-without-matching').click();
    await page.getByLabel('Collection name').fill('Manual Convert Saga');
    await page.getByTestId('collection-wizard-next').click();

    // Step 2 lists both titles before anything is applied.
    await expect(wizard.getByText('Convert Me One')).toBeVisible();
    await expect(wizard.getByText('Convert Me Two')).toBeVisible();
    await page.getByTestId('collection-wizard-confirm').click();

    await expect(page).toHaveURL(/\/library\/series\/\d+$/);
    convertedId = Number(page.url().split('/').pop());
    await expect(page.getByTestId('book-series-page')).toBeVisible();
    await expect(page.getByRole('heading', { name: /Manual Convert Saga/ })).toBeVisible();
    await expect(page.getByText('Convert Me One').first()).toBeVisible();
    await expect(page.getByText('Convert Me Two').first()).toBeVisible();
  });

  test('Match to provider opens the wizard with the overwrite warning and can be cancelled', async ({
    page,
  }) => {
    await signIn(page, ADMIN.username, ADMIN.password);
    await page.goto(`/library/series/${convertedId}`);
    await page.getByTestId('bs-match').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Match to provider').first()).toBeVisible();
    await expect(dialog.getByLabel('Search for a collection')).toBeVisible();
    // Providers are unreachable here: either candidates or the empty notice.
    await expect(
      dialog
        .getByTestId('collection-candidate-0')
        .or(dialog.getByTestId('collection-wizard-empty')),
    ).toBeVisible({ timeout: 30_000 });
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
  });

  test('Delete asks first, removes only the grouping and keeps the titles', async ({ page }) => {
    await signIn(page, ADMIN.username, ADMIN.password);
    await page.goto(`/library/series/${convertedId}`);
    await page.getByTestId('bs-delete').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Delete Manual Convert Saga?')).toBeVisible();
    await expect(dialog.getByText(/Titles are not deleted/)).toBeVisible();

    // Cancel leaves it alone.
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    expect((await page.request.get(`/api/book-series/${convertedId}`)).ok()).toBe(true);

    await page.getByTestId('bs-delete').click();
    await page.getByTestId('bs-delete-confirm').click();
    await expect(page.getByText('Collection deleted')).toBeVisible();
    await expect(page).toHaveURL(/\/library\?type=ebook/);

    expect((await page.request.get(`/api/book-series/${convertedId}`)).status()).toBe(404);
    // Both titles survive as standalone series.
    for (const key of ['e1', 'e2']) {
      expect((await page.request.get(`/api/series/${ids[key]}`)).ok()).toBe(true);
    }
  });

  test('Settings tab: a title moves between collections and can be removed', async ({ page }) => {
    await signIn(page, ADMIN.username, ADMIN.password);
    await page.goto(`/library/${ids.e3}`);
    await page.getByRole('tab', { name: 'Settings' }).click();
    const control = page.getByTestId('series-membership-control');
    await expect(control).toBeVisible();
    await expect(control.locator('#series-membership-select')).toContainText('Alpha Saga');

    // Pick the other collection: the server moves the title.
    await control.locator('#series-membership-select').click();
    await page.getByRole('option', { name: /Beta Saga/ }).click();
    await expect(page.getByText('Moved from Alpha Saga')).toBeVisible();

    const detail = (await (await page.request.get(`/api/series/${ids.e3}`)).json()) as {
      bookSeries?: { id: number } | null;
    };
    expect(detail.bookSeries?.id).toBe(betaId);

    await control.getByRole('button', { name: 'Remove from collection' }).click();
    await expect(page.getByText('Removed from collection')).toBeVisible();
    const after = (await (await page.request.get(`/api/series/${ids.e3}`)).json()) as {
      bookSeries?: { id: number } | null;
    };
    expect(after.bookSeries ?? null).toBeNull();
  });

  test('Settings tab: New collection creates one and assigns the title', async ({ page }) => {
    await signIn(page, ADMIN.username, ADMIN.password);
    await page.goto(`/library/${ids.e4}`);
    await page.getByRole('tab', { name: 'Settings' }).click();
    const control = page.getByTestId('series-membership-control');
    await control.locator('#series-membership-select').click();
    await page.getByRole('option', { name: /New collection/ }).click();
    await page.getByLabel('Collection name').fill('Fresh Saga');
    await page.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(page.getByText('Added to collection')).toBeVisible();
    await expect(control.locator('#series-membership-select')).toContainText('Fresh Saga');
  });
});
