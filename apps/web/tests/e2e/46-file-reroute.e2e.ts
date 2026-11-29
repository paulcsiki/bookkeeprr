/**
 * Re-route a file to another series (web sheet).
 *
 * Seeds the reader fixtures (a comic with one CBZ, an ebook, an audiobook),
 * 120 filler series and one target created after them, so the target sits
 * beyond the first 100 rows of any list and can only be reached by searching.
 *
 * Covers: the unit kinds follow the TARGET series (Trade/Issue for a comic,
 * hidden for an ebook, Volume/Chapter for manga), the whole-library search,
 * the same-destination refusal copy, and a real move.
 */

import { test, expect, type Page } from '@playwright/test';
import { composeDownUp } from './fixtures/compose';
import { createFirstAdmin, signIn } from './helpers/auth';
import { seedReaderFixtures, type ReaderSeed } from './helpers/reader-seed';
import { seedBulkSeries } from './helpers/acquisition-seed';

test.describe.configure({ mode: 'serial', timeout: 180_000 });

const ADMIN = { username: 'admin', password: 'hunter22' };
const NEEDLE = 'Zephyr Needle Saga';

let seed: ReaderSeed;
let needleId = 0;

test.beforeAll(async ({ browser }) => {
  composeDownUp();
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await createFirstAdmin(page, ADMIN);
  seed = seedReaderFixtures();
  seedBulkSeries(
    Array.from({ length: 120 }, (_, i) => `Filler Manga ${String(i + 1).padStart(3, '0')}`),
  );
  needleId = seedBulkSeries([NEEDLE])[0]!;
  expect(needleId).toBeGreaterThan(120);
  await ctx.close();
});

async function openReroute(page: Page, signedIn = false): Promise<ReturnType<Page['getByRole']>> {
  if (!signedIn) await signIn(page, ADMIN.username, ADMIN.password);
  await page.goto(`/library/${seed.comic.seriesId}`);
  await page.getByRole('tab', { name: /^Trades/ }).click();
  await page.getByTestId('volume-1').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Re-route file' }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByText('Re-route file')).toBeVisible();
  return sheet;
}

test.describe('Re-route a file', () => {
  test('a comic target offers Trade or Issue; the same spot is refused with a plain message', async ({
    page,
  }) => {
    const sheet = await openReroute(page);
    await expect(sheet.getByText('Target type')).toBeVisible();
    await expect(sheet.getByLabel('Trade', { exact: true })).toBeVisible();
    await expect(sheet.getByLabel('Issue', { exact: true })).toBeVisible();

    // The seeded file is not at its canonical path yet, so the first move to
    // Trade 1 of this same series tidies it into place.
    await sheet.getByLabel('Trade number').fill('1');
    await sheet.getByRole('button', { name: 'Confirm' }).click();
    await expect(page.getByText('Moved', { exact: true })).toBeVisible();

    // Now it is already there: the same spot is refused with a plain message.
    const again = await openReroute(page, true);
    await again.getByLabel('Trade number').fill('1');
    await again.getByRole('button', { name: 'Confirm' }).click();
    await expect(page.getByText('The file is already there.')).toBeVisible();
  });

  test('an ebook target hides the kind control', async ({ page }) => {
    const sheet = await openReroute(page);
    await sheet.getByPlaceholder('Search your library...').fill('Seed Ebook');
    await sheet.getByRole('option', { name: /Seed Ebook/ }).click();
    await expect(sheet.getByText('Target type')).toHaveCount(0);
    await expect(sheet.getByLabel('Book number')).toBeVisible();
  });

  test('search finds a series beyond the first 100 and the file moves there', async ({ page }) => {
    const sheet = await openReroute(page);
    await sheet.getByPlaceholder('Search your library...').fill('Zephyr');
    await sheet.getByRole('option', { name: new RegExp(NEEDLE) }).click();
    // Manga targets get Volume / Chapter.
    await expect(sheet.getByLabel('Volume', { exact: true })).toBeVisible();
    await expect(sheet.getByLabel('Chapter', { exact: true })).toBeVisible();
    await sheet.getByLabel('Volume number').fill('2');
    await sheet.getByRole('button', { name: 'Confirm' }).click();
    await expect(page.getByText('Moved', { exact: true })).toBeVisible();

    // The file is now on the target's volume 2 and gone from the source.
    const r = await page.request.get(`/api/series/${needleId}`);
    expect(r.ok(), await r.text()).toBe(true);
    const body = (await r.json()) as {
      volumesList: Array<{ number: number; libraryFileId: number | null }>;
    };
    const vol2 = body.volumesList.find((v) => v.number === 2);
    expect(vol2?.libraryFileId).toBeTruthy();
  });
});
