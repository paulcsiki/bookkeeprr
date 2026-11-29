/**
 * Live acquisition journey e2e.
 *
 * The series page polls GET /api/series/{id}/acquisition and re-labels each
 * volume tile as its download moves: Queued -> {pct}% -> Importing -> Imported
 * -> owned, with Searching for a volume a search job is looking for. This spec
 * drives the download rows through those states by raw SQL inside the
 * container (helpers/acquisition-seed.ts), never reloads the page, and checks:
 *   - each tile's label follows its row,
 *   - no tile moves or resizes across any transition (bounding boxes equal
 *     within 0.5px),
 *   - the hero's "View in Activity" link opens /activity?series=<id> showing
 *     only this series' downloads.
 *
 * No torrent client is configured, so qbt-watch leaves the seeded rows alone
 * and the endpoint reports the DB progress.
 */

import { test, expect, type Locator, type Page } from '@playwright/test';
import { composeDownUp } from './fixtures/compose';
import { createFirstAdmin, signIn } from './helpers/auth';
import {
  linkFile,
  seedAcquisitionJourney,
  enqueueSearch,
  seedFutureSeries,
  seriesGrabs,
  setDownload,
  type AcquisitionSeed,
} from './helpers/acquisition-seed';

test.describe.configure({ timeout: 180_000 });

const ADMIN = { username: 'admin', password: 'hunter22' };
const UI_TIMEOUT = 10_000;
const TOLERANCE = 0.5;

type Box = { x: number; y: number; width: number; height: number };

let seed: AcquisitionSeed;

test.beforeAll(async ({ browser }) => {
  composeDownUp();

  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await createFirstAdmin(page, ADMIN);
  await ctx.close();

  seed = seedAcquisitionJourney();
});

function tile(page: Page, n: number): Locator {
  return page.getByTestId(`volume-${n}`);
}

async function boxes(page: Page): Promise<Box[]> {
  const out: Box[] = [];
  for (const n of [1, 2, 3]) {
    const b = await tile(page, n).boundingBox();
    expect(b, `volume-${n} should have a bounding box`).not.toBeNull();
    out.push(b!);
  }
  return out;
}

function expectSameBoxes(before: Box[], after: Box[], step: string): void {
  before.forEach((b, i) => {
    const a = after[i]!;
    for (const k of ['x', 'y', 'width', 'height'] as const) {
      expect(
        Math.abs(a[k] - b[k]),
        `${step}: volume-${i + 1} ${k} moved from ${b[k]} to ${a[k]}`,
      ).toBeLessThanOrEqual(TOLERANCE);
    }
  });
}

test.describe('Live acquisition journey', () => {
  test('tiles follow their downloads without a reload and never move', async ({ page }) => {
    await signIn(page, ADMIN.username, ADMIN.password);
    await page.goto(`/library/${seed.seriesId}`);
    await expect(page.getByRole('heading', { name: /Seed Journey Series/i })).toBeVisible();

    // A marker on window survives in-place updates (including same-document
    // history changes) but not a reload: the page must update in place.
    await page.evaluate(() => {
      (window as unknown as { __acqJourney?: boolean }).__acqJourney = true;
    });

    await page.getByRole('tab', { name: /^Volumes/ }).click();
    // Park the pointer away from the grid so no tile sits in its hover lift.
    await page.mouse.move(0, 0);

    const [v1, v2, v3] = [tile(page, 1), tile(page, 2), tile(page, 3)];
    const [d1, d2] = seed.downloadIds as [number, number];

    // Initial: two queued downloads and one volume being searched for.
    await expect(v1).toHaveAttribute('data-state', 'queued', { timeout: UI_TIMEOUT });
    await expect(v1).toContainText('Queued');
    await expect(v1).toContainText('qBittorrent');
    await expect(v2).toHaveAttribute('data-state', 'queued', { timeout: UI_TIMEOUT });
    await expect(v3).toHaveAttribute('data-state', 'searching', { timeout: UI_TIMEOUT });
    await expect(v3).toContainText('Searching');
    await expect(page.getByRole('link', { name: /2 downloading · View in Activity/ })).toBeVisible({
      timeout: UI_TIMEOUT,
    });
    const start = await boxes(page);

    // Volume 1 starts downloading at 40%.
    setDownload(d1, 'downloading', 0.4);
    await expect(v1).toHaveAttribute('data-state', 'downloading', { timeout: UI_TIMEOUT });
    await expect(v1).toContainText('40%');
    await expect(v1.getByTestId('volume-progress')).toHaveAttribute('style', /width:\s*40%/);
    expectSameBoxes(start, await boxes(page), 'queued -> downloading');

    // Volume 1 finishes and imports; volume 2 starts downloading.
    setDownload(d1, 'importing', 1);
    setDownload(d2, 'downloading', 0.4);
    await expect(v1).toHaveAttribute('data-state', 'importing', { timeout: UI_TIMEOUT });
    await expect(v1).toContainText('Importing');
    await expect(v1.getByTestId('volume-indeterminate')).toBeVisible();
    await expect(v2).toHaveAttribute('data-state', 'downloading', { timeout: UI_TIMEOUT });
    await expect(v2).toContainText('40%');
    expectSameBoxes(start, await boxes(page), 'downloading -> importing');

    // Volume 1's file is linked: it flashes "Imported" and becomes owned.
    // Volume 2 moves on to importing.
    linkFile(seed.seriesId, seed.volumeIds[0]!, d1);
    setDownload(d2, 'importing', 1);
    // The badge renders together with the owned state and lasts only 1.5 s,
    // so catch it first.
    await expect(v1.getByText('Imported', { exact: true })).toBeVisible({ timeout: UI_TIMEOUT });
    await expect(v1).toHaveAttribute('data-state', 'owned');
    expectSameBoxes(start, await boxes(page), 'importing -> imported');
    await expect(v1.getByText('Imported', { exact: true })).toHaveCount(0, {
      timeout: UI_TIMEOUT,
    });
    await expect(v2).toHaveAttribute('data-state', 'importing', { timeout: UI_TIMEOUT });
    await expect(v3).toHaveAttribute('data-state', 'searching');
    expectSameBoxes(start, await boxes(page), 'imported -> owned');

    expect(
      await page.evaluate(() => (window as unknown as { __acqJourney?: boolean }).__acqJourney),
      'the series page must not reload',
    ).toBe(true);

    // Hero link: one download still in flight; it opens Activity filtered to this series.
    const activityLink = page.getByRole('link', { name: /1 downloading · View in Activity/ });
    await expect(activityLink).toBeVisible({ timeout: UI_TIMEOUT });
    await activityLink.click();
    await expect(page).toHaveURL(new RegExp(`/activity\\?series=${seed.seriesId}$`));

    const rows = page.getByTestId('activity-row');
    await expect(rows.filter({ hasText: seed.releaseTitles[0]! })).toBeVisible({
      timeout: UI_TIMEOUT,
    });
    await expect(rows.filter({ hasText: seed.releaseTitles[1]! })).toBeVisible();
    await expect(rows).toHaveCount(2);
    await expect(page.getByText(seed.otherReleaseTitle)).toHaveCount(0);
    await expect(
      page.getByRole('link', { name: 'Seed Journey Series - clear series filter' }),
    ).toBeVisible();

    // The imported volume 1 row sits under Done; the importing one under Active.
    await page.getByRole('tab', { name: /^Done/ }).click();
    await expect(rows.filter({ hasText: seed.releaseTitles[0]! })).toBeVisible();
    await expect(rows.filter({ hasText: seed.releaseTitles[1]! })).toHaveCount(0);
    await page.getByRole('tab', { name: /^Active/ }).click();
    await expect(rows.filter({ hasText: seed.releaseTitles[1]! })).toBeVisible();
    await expect(rows.filter({ hasText: seed.releaseTitles[0]! })).toHaveCount(0);
  });

  test('Monitor all removes the future banner without moving the grid', async ({ page }) => {
    const future = seedFutureSeries();
    await signIn(page, ADMIN.username, ADMIN.password);
    await page.goto(`/library/${future.seriesId}`);
    await page.getByRole('tab', { name: /^Volumes/ }).click();
    await page.mouse.move(0, 0);

    const banner = page.getByTestId('future-banner');
    await expect(banner).toContainText(
      'Only new volumes are watched. 3 earlier volumes are not monitored.',
      { timeout: UI_TIMEOUT },
    );
    await expect(tile(page, 1)).toHaveAttribute('data-state', 'unmonitored', {
      timeout: UI_TIMEOUT,
    });
    const before = await tile(page, 1).boundingBox();
    expect(before, 'volume-1 should have a bounding box').not.toBeNull();

    await page.getByRole('button', { name: 'Monitor all' }).click();
    await expect(banner).toHaveCount(0, { timeout: UI_TIMEOUT });
    await expect(tile(page, 1)).toHaveAttribute('data-state', /^(missing|searching)$/, {
      timeout: UI_TIMEOUT,
    });
    await page.mouse.move(0, 0);
    const after = await tile(page, 1).boundingBox();
    expect(after, 'volume-1 should still have a bounding box').not.toBeNull();
    for (const k of ['x', 'y', 'width', 'height'] as const) {
      expect(
        Math.abs(after![k] - before![k]),
        `banner -> Monitor all: volume-1 ${k} moved from ${before![k]} to ${after![k]}`,
      ).toBeLessThanOrEqual(TOLERANCE);
    }
  });

  test('a future series grabs nothing from the backlog until Monitor all', async ({ page }) => {
    test.setTimeout(420_000);
    await signIn(page, ADMIN.username, ADMIN.password);

    // A real torrent client and an indexer that serves "Mock Test Series v01",
    // so a grab of the backlog volume 1 would show up as a download row.
    const qbt = await page.request.put('/api/settings/qbt', {
      data: {
        host: 'qbittorrent',
        port: 8080,
        username: 'admin',
        password: 'adminadmin',
        useHttps: false,
      },
    });
    expect(qbt.status(), await qbt.text()).toBe(200);
    const idx = await page.request.post('/api/indexers', {
      data: {
        kind: 'nyaa',
        name: 'mock-nyaa-future',
        baseUrl: 'http://mock-nyaa:8080',
        enabled: true,
        configJson: {
          kind: 'nyaa',
          queryTemplate: '{title}',
          contentTypes: ['manga'],
          categoryByContentType: { manga: '3_1' },
          pollIntervalSeconds: 60,
        },
      },
    });
    expect(idx.status(), await idx.text()).toBeLessThan(400);

    // Volumes 1-4, floor 3: the mock release (volume 1) is backlog.
    const future = seedFutureSeries('Mock Test Series');

    // Run one search + auto-grab cycle: the job completing means the release was
    // upserted and auto-grab ran (it runs inside the search handler).
    enqueueSearch(future.seriesId);
    await expect
      .poll(
        () => {
          const g = seriesGrabs(future.seriesId);
          return g.searchesDone >= 1 && g.releases >= 1;
        },
        {
          message: 'a release search should complete and upsert the mock release',
          timeout: 170_000,
          intervals: [1_000, 2_000, 3_000],
        },
      )
      .toBe(true);
    expect(seriesGrabs(future.seriesId).downloads, 'backlog release must not be grabbed').toBe(0);

    await page.goto(`/library/${future.seriesId}`);
    await page.getByRole('tab', { name: /^Volumes/ }).click();
    await expect(page.getByTestId('future-banner')).toBeVisible({ timeout: UI_TIMEOUT });
    await expect(tile(page, 1)).toHaveAttribute('data-state', 'unmonitored', {
      timeout: UI_TIMEOUT,
    });
    await page.getByRole('button', { name: 'Monitor all' }).click();
    await expect(page.getByTestId('future-banner')).toHaveCount(0, { timeout: UI_TIMEOUT });

    // Positive control: Monitor all queues a release search; its auto-grab hands
    // the release to the client, so the earlier zero was the future floor and not
    // an inert pipeline.
    try {
      await expect
        .poll(() => seriesGrabs(future.seriesId).downloads, {
          message: 'after Monitor all the release should be grabbed',
          timeout: 170_000,
          intervals: [1_000, 2_000, 3_000],
        })
        .toBeGreaterThan(0);
    } catch (e) {
      throw new Error(`${(e as Error).message}: ${JSON.stringify(seriesGrabs(future.seriesId))}`, {
        cause: e,
      });
    }
    await expect(tile(page, 1)).toHaveAttribute(
      'data-state',
      /^(missing|searching|queued|downloading|importing)$/,
      { timeout: UI_TIMEOUT },
    );
  });
});
