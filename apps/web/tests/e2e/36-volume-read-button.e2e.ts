/**
 * Volume Read button e2e (Spec 36).
 *
 * The series-detail Volumes (Trades for comics) tab links a volume's cover to
 * the reader ONLY for volumes that own a library file; the rest are "Not on
 * disk" placeholders. Clicking it navigates to /read/v/<volumeId>, where the generic
 * <Reader> resolves the volume's manifest and mounts the matching surface —
 * for the seeded CBZ that's the comics reader (data-testid="reader-comics").
 *
 * Seeding reuses the reader fixtures (helpers/reader-seed.ts): a comic series
 * with volume 1 backed by a real sample.cbz in /media. An extra, unowned
 * volume 2 is added via the admin volumes endpoint to prove the negative case.
 */

import { test, expect } from '@playwright/test';
import { composeDownUp } from './fixtures/compose';
import { createFirstAdmin, signIn } from './helpers/auth';
import { seedReaderFixtures, type ReaderSeed } from './helpers/reader-seed';

test.describe.configure({ timeout: 180_000 });

const ADMIN = { username: 'admin', password: 'hunter22' };

let seed: ReaderSeed;
let unownedVolumeId: number;

test.beforeAll(async ({ browser }) => {
  composeDownUp();

  // First-run admin initialises the DB + a default quality profile, which the
  // raw-SQL reader seed depends on. Do it before seeding.
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await createFirstAdmin(page, ADMIN);

  seed = seedReaderFixtures();

  // Add an unowned volume 2 to the comic series (no library file attached).
  await signIn(page, ADMIN.username, ADMIN.password);
  const created = await page.request.post(`/api/series/${seed.comic.seriesId}/volumes`, {
    data: { from: 2, to: 2 },
  });
  expect(created.status(), await created.text()).toBe(201);

  // Resolve volume 2's id from the volumes list.
  const list = await page.request.get(`/api/series/${seed.comic.seriesId}/volumes`);
  expect(list.ok(), await list.text()).toBe(true);
  const body = (await list.json()) as { volumes: Array<{ id: number; number: number }> };
  const vol2 = body.volumes.find((v) => v.number === 2);
  expect(vol2, 'volume 2 should exist after the bulk-create').toBeDefined();
  unownedVolumeId = vol2!.id;

  await ctx.close();
});

test.describe('Volume Read button', () => {
  test('Trades tab shows Read only for the owned volume; click opens /read/v/<id>', async ({
    page,
  }) => {
    await signIn(page, ADMIN.username, ADMIN.password);
    await page.goto(`/library/${seed.comic.seriesId}`);

    await expect(page.getByRole('heading', { name: /Seed Comic/i })).toBeVisible();

    // Comics call their volumes trades (issues are chapters): open the Trades tab (label carries the count).
    await page.getByRole('tab', { name: /^Trades/ }).click();

    // The owned volume's cover links to its reader; the unowned one is a
    // "Not on disk" placeholder that opens Search releases instead.
    const owned = page.getByTestId('volume-1');
    await expect(owned).toHaveAttribute('data-state', 'owned');
    const readLink = owned.getByRole('link', { name: /^Read / });
    await expect(readLink).toHaveAttribute('href', `/read/v/${seed.comic.volumeId}`);
    await expect(page.getByTestId('volume-2')).toHaveAttribute('data-state', 'missing');

    // The unowned volume gets no Read link: nothing links to its reader URL.
    await expect(page.locator(`a[href="/read/v/${unownedVolumeId}"]`)).toHaveCount(0);

    // The hero's primary Read button opens the first volume on disk.
    await expect(page.getByTestId('hero-read')).toHaveAttribute(
      'href',
      `/read/v/${seed.comic.volumeId}`,
    );

    // Right-clicking the owned volume opens its actions menu (same items as
    // the ellipsis button); the unowned one has no menu.
    await owned.click({ button: 'right' });
    const volMenu = page.getByRole('menu', { name: /^Actions for / });
    await expect(volMenu.getByRole('menuitem', { name: 'Read', exact: true })).toBeVisible();
    await expect(volMenu.getByRole('menuitem', { name: 'Mark as read' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(volMenu).toHaveCount(0);

    // Click Read → the volume-addressed reader route.
    await readLink.click();
    await expect(page).toHaveURL(`/read/v/${seed.comic.volumeId}`);

    // The reader shell mounts: the CBZ volume resolves to the comics surface.
    await expect(page.getByTestId('reader-comics')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByAltText('Page 1')).toBeVisible();
  });
});
