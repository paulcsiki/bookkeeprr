import { test, expect } from '@playwright/test';
import { composeDownUp } from './fixtures/compose';
import { createFirstAdmin, signIn } from './helpers/auth';
import { seedForceGrab } from './helpers/acquisition-seed';

test.describe.configure({ timeout: 180_000 });

const ADMIN = { username: 'admin', password: 'hunter22' };

// qBittorrent service from docker-compose.e2e.yml (auth disabled in its config).
const QBT = {
  host: 'qbittorrent',
  port: 8080,
  username: 'admin',
  password: 'adminadmin',
  useHttps: false,
} as const;

// Any syntactically valid btih magnet works: qBittorrent accepts the add and
// lists the torrent immediately (metaDL / stalled state — no peers needed for
// this test, we only assert the grab landed).
const HASH = 'fedcba9876543210fedcba9876543210fedcba98';
const MAGNET = `magnet:?xt=urn:btih:${HASH}&dn=Manual+E2E+Release`;

test.beforeAll(async ({ browser }) => {
  composeDownUp();

  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await createFirstAdmin(page, ADMIN);
  await ctx.close();
});

test.describe('Manual torrent/magnet grab', () => {
  test('series detail → More → Add a download manually → magnet → download appears in qBt + /activity with MANUAL label', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await signIn(page, ADMIN.username, ADMIN.password);

    // 1. Configure qBittorrent (compose service).
    const putRes = await page.request.put('/api/settings/qbt', { data: QBT });
    expect(putRes.status(), await putRes.text()).toBe(200);

    // 2. Seed a series (needs the seeded quality profile).
    const profilesRes = await page.request.get('/api/quality-profiles');
    expect(profilesRes.ok()).toBe(true);
    const profiles = (await profilesRes.json()) as Array<{ id: number }>;
    expect(profiles.length, 'expected a seeded quality profile').toBeGreaterThan(0);

    const seriesRes = await page.request.post('/api/series', {
      data: {
        contentType: 'manga',
        titleEnglish: 'Manual Grab Series',
        titleRomaji: 'Manual Grab Series',
        status: 'releasing',
        rootPath: '/media/manga',
        qualityProfileId: profiles[0]!.id,
      },
    });
    expect(seriesRes.status(), await seriesRes.text()).toBeLessThan(400);
    const series = (await seriesRes.json()) as { id: number };

    // 3. Open the series detail and the Add-manually dialog (hero More menu).
    await page.goto(`/library/${series.id}`);
    await page.getByRole('button', { name: 'More actions' }).click();
    await page.getByRole('menuitem', { name: 'Add a download manually' }).click();

    // 4. Paste the magnet; the mono info-hash preview confirms client parsing.
    const magnetInput = page.getByLabel('Magnet link');
    await magnetInput.fill(MAGNET);
    await expect(page.getByText(`infohash ${HASH}`)).toBeVisible();

    await page.getByRole('button', { name: 'Add to downloads' }).click();
    await expect(page.getByText('Added to downloads')).toBeVisible({ timeout: 20_000 });

    // 5. The download row exists with the manual sentinel indexer.
    type DownloadsBody = {
      downloads: Array<{
        qbtHash: string | null;
        release: { title: string; indexerGuid: string; indexerKind: string | null } | null;
      }>;
    };
    const dlRes = await page.request.get('/api/downloads');
    expect(dlRes.ok(), await dlRes.text()).toBe(true);
    const dlBody = (await dlRes.json()) as DownloadsBody;
    const row = dlBody.downloads.find((d) => d.qbtHash?.toLowerCase() === HASH);
    expect(row, `expected a download row for ${HASH}`).toBeDefined();
    expect(row!.release?.title).toBe('Manual E2E Release'); // magnet dn=
    expect(row!.release?.indexerGuid).toBe(`manual:${HASH}`);
    expect(row!.release?.indexerKind).toBe('manual');

    // 6. The torrent actually landed in qBittorrent (host port 18090, auth
    //    bypassed in qBittorrent.conf — same pattern as 11-acquisition-pipeline).
    const qbtRes = await page.request.get('http://localhost:18090/api/v2/torrents/info');
    expect(qbtRes.ok(), await qbtRes.text()).toBe(true);
    const torrents = (await qbtRes.json()) as Array<{ hash: string }>;
    expect(
      torrents.some((t) => t.hash.toLowerCase() === HASH),
      `qBt torrents: ${JSON.stringify(torrents.map((t) => t.hash))}`,
    ).toBe(true);

    // 7. /activity shows the row with the MANUAL badge + the release title.
    await page.goto('/activity');
    await expect(page.getByText('Manual E2E Release')).toBeVisible();
    await expect(page.getByText('MANUAL', { exact: true })).toBeVisible();
  });

  test('re-adding the same magnet is rejected as a duplicate (409)', async ({ page }) => {
    await signIn(page, ADMIN.username, ADMIN.password);

    const seriesList = await page.request.get('/api/series');
    expect(seriesList.ok()).toBe(true);
    const sBody = (await seriesList.json()) as {
      rows: Array<{ id: number; titleEnglish: string | null }>;
    };
    const series = sBody.rows.find((s) => s.titleEnglish === 'Manual Grab Series');
    expect(series, 'first test should have created the series').toBeDefined();

    const res = await page.request.post(`/api/series/${series!.id}/manual-grab`, {
      data: { magnet: MAGNET },
    });
    expect(res.status(), await res.text()).toBe(409);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBeTruthy();
  });
});

test.describe('Grab anyway', () => {
  test("force grab reuses the release's own failed download; another release's download is named in the 409", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await signIn(page, ADMIN.username, ADMIN.password);
    const putRes = await page.request.put('/api/settings/qbt', { data: QBT });
    expect(putRes.status(), await putRes.text()).toBe(200);

    const seed = seedForceGrab();

    // Without force the release's own failed row blocks the grab, and the 409
    // names that download so the UI can offer "View download".
    const plain = await page.request.post(`/api/releases/${seed.ownReleaseId}/grab`, {
      data: {},
    });
    expect(plain.status(), await plain.text()).toBe(409);
    expect(((await plain.json()) as { downloadId?: number }).downloadId).toBe(seed.ownDownloadId);

    // Force revives that very row instead of adding a second one.
    const forced = await page.request.post(`/api/releases/${seed.ownReleaseId}/grab`, {
      data: { force: true },
    });
    expect(forced.status(), await forced.text()).toBe(201);
    expect(((await forced.json()) as { downloadId: number }).downloadId).toBe(seed.ownDownloadId);

    const dl = await page.request.get('/api/downloads');
    const rows = (
      (await dl.json()) as {
        downloads: Array<{ id: number; status: string; release: { title: string } | null }>;
      }
    ).downloads.filter((d) => d.release?.title === 'Force Own Release');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.id).toBe(seed.ownDownloadId);
    expect(rows[0]!.status).not.toBe('failed');

    // A download owned by a DIFFERENT release still refuses a forced grab and
    // reports which download is in the way.
    const blocked = await page.request.post(`/api/releases/${seed.blockedReleaseId}/grab`, {
      data: { force: true },
    });
    expect(blocked.status(), await blocked.text()).toBe(409);
    expect(((await blocked.json()) as { downloadId?: number }).downloadId).toBe(
      seed.otherDownloadId,
    );
  });
});
