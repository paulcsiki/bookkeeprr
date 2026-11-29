import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { runAutoGrabForSeries } from '@/server/auto-grab/run';
import { autoGrabSetting } from '@/server/db/settings/auto-grab';
import { suwayomiSetting } from '@/server/db/settings/suwayomi';
import { qbtConnectionSetting } from '@/server/db/settings/qbt';
import { torrentClientSetting } from '@/server/db/settings/torrent-client';
import { ensureSuwayomiIndexer } from '@/server/db/indexers';
import { insertSeries, getSeries } from '@/server/db/series';
import { insertVolume } from '@/server/db/volumes';
import { insertChapter } from '@/server/db/chapters';
import { upsertReleaseByGuid, getRelease } from '@/server/db/releases';
import { insertDownload } from '@/server/db/downloads';
import { updateQualityProfile } from '@/server/db/quality-profiles';
import { insertLibraryFile } from '@/server/db/library-files';
import { confirmLink, markLinkBroken } from '@/server/db/suwayomi-links';
import { queryAuditEvents } from '@/server/db/audit';
import * as grabber from '@/server/grabber';
import * as notifications from '@/server/notifications';

let h: SeedHandle;
let tmpConfig: string;
let suwayomiIndexerId: number;

async function configureSuwayomi(maxConcurrentDownloads = 3): Promise<void> {
  await suwayomiSetting.set({
    enabled: true,
    baseUrl: 'http://suwayomi:4567',
    authMode: 'none',
    username: '',
    password: '',
    preferredSources: [],
    maxEnqueuePerSeriesPerCycle: 5,
    maxConcurrentDownloads,
  });
}

async function configureQbt(): Promise<void> {
  await qbtConnectionSetting.set({
    host: 'qbt',
    port: 8080,
    username: 'admin',
    password: 'pw',
    useHttps: false,
  });
}

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  tmpConfig = mkdtempSync(join(tmpdir(), 'bk-ag-suwa-'));
  process.env.BOOKKEEPRR_CONFIG_DIR = tmpConfig;
  await autoGrabSetting.set({ dryRun: false, stallTimeoutMinutes: 30 });
  await configureSuwayomi();
  suwayomiIndexerId = await ensureSuwayomiIndexer();
});
afterEach(() => {
  delete process.env.BOOKKEEPRR_CONFIG_DIR;
  h.cleanup();
  rmSync(tmpConfig, { recursive: true, force: true });
  vi.restoreAllMocks();
});

async function mkSeries(
  title: string,
  granularity: 'volume' | 'chapter',
  link = true,
): Promise<number> {
  const id = await insertSeries({
    contentType: 'manga',
    status: 'releasing',
    rootPath: `/media/manga/${title}`,
    qualityProfileId: h.qpId,
    titleEnglish: title,
    granularity,
    monitoring: 'all',
    totalVolumes: granularity === 'volume' ? 1 : null,
  });
  if (link) {
    await confirmLink(id, {
      sourceId: '100',
      sourceName: 'Src',
      mangaId: id,
      mangaTitle: title,
      mangaUrl: `/manga/${id}`,
      thumbnailUrl: null,
      chapterCount: null,
    });
  }
  return id;
}

/** Volume 1 with chapters 1..3 mapped to it. */
async function mapVolume1(seriesId: number): Promise<void> {
  const vol = await insertVolume({ seriesId, number: 1, title: 'v1' });
  for (let n = 1; n <= 3; n++) {
    await insertChapter({ seriesId, numberText: String(n), numberSort: n, volumeId: vol });
  }
}

async function torrentVol1(seriesId: number): Promise<number> {
  return upsertReleaseByGuid({
    indexerId: h.indexerId,
    indexerGuid: `t-${seriesId}-v1`,
    seriesId,
    title: 'Series v01',
    link: `magnet:?xt=urn:btih:${String(seriesId).padStart(40, '0')}`,
    targetKind: 'volume',
    targetLow: 1,
    targetHigh: 1,
    groupName: null,
    language: 'en',
    sizeBytes: 100 * 1024 * 1024,
    seeders: 50,
    leechers: 1,
    publishedAt: new Date(),
    score: 75,
  });
}

async function suwayomiChapter(seriesId: number, n: number): Promise<number> {
  return upsertReleaseByGuid({
    indexerId: suwayomiIndexerId,
    indexerGuid: `suwayomi:${seriesId}:${n}`,
    seriesId,
    title: `Series - Ch. ${n}`,
    link: `suwayomi:${seriesId}:${n}`,
    targetKind: 'chapter',
    targetLow: n,
    targetHigh: n,
    groupName: null,
    language: 'en',
    sizeBytes: 0,
    seeders: 0,
    leechers: 0,
    publishedAt: new Date(),
    score: -1000,
  });
}

const OK = { ok: true as const, result: { downloadId: 1, clientRef: 'x', qbtHash: 'x' } };

describe('auto-grab Suwayomi pass', () => {
  it('Suwayomi-only install: no torrent attempt, grabs the Suwayomi chapters', async () => {
    const sid = await mkSeries('Only', 'volume');
    await mapVolume1(sid);
    const torrentId = await torrentVol1(sid);
    const chIds = [await suwayomiChapter(sid, 1), await suwayomiChapter(sid, 2)];
    chIds.push(await suwayomiChapter(sid, 3));

    const grabSpy = vi.spyOn(grabber, 'grabRelease').mockResolvedValue(OK);
    const notifySpy = vi.spyOn(notifications, 'safeNotifyFailure').mockResolvedValue();

    const r = await runAutoGrabForSeries((await getSeries(sid))!);

    expect(grabSpy.mock.calls.map((c) => c[0])).toEqual(chIds);
    expect(r.succeeded).toBe(3);
    const torrent = await getRelease(torrentId);
    expect(torrent?.grabAttempts).toBe(0);
    expect(torrent?.grabFailedAt).toBeNull();
    expect(notifySpy).not.toHaveBeenCalled();
  });

  it('torrent first: a torrent covering vol 1 is grabbed, its chapters are not', async () => {
    await configureQbt();
    const sid = await mkSeries('Both', 'volume');
    await mapVolume1(sid);
    const torrentId = await torrentVol1(sid);
    for (let n = 1; n <= 3; n++) await suwayomiChapter(sid, n);

    const grabSpy = vi.spyOn(grabber, 'grabRelease').mockResolvedValue(OK);
    await runAutoGrabForSeries((await getSeries(sid))!);

    expect(grabSpy.mock.calls.map((c) => c[0])).toEqual([torrentId]);
  });

  it('skip-torrents follows the active torrent client (none: skipped; rTorrent: attempted)', async () => {
    const sid = await mkSeries('Follow', 'volume');
    await mapVolume1(sid);
    const torrentId = await torrentVol1(sid);
    const grabSpy = vi.spyOn(grabber, 'grabRelease').mockResolvedValue(OK);

    // Suwayomi on, no torrent client: the torrent release is not attempted.
    await runAutoGrabForSeries((await getSeries(sid))!);
    expect(grabSpy.mock.calls.map((c) => c[0])).not.toContain(torrentId);

    // rTorrent becomes the active client: the torrent release is attempted.
    await torrentClientSetting.set({
      ...(await torrentClientSetting.get()),
      kind: 'rtorrent',
      rtorrent: { url: 'http://rt:5000/RPC2', username: '', password: '' },
    });
    grabSpy.mockClear();
    await runAutoGrabForSeries((await getSeries(sid))!);
    expect(grabSpy.mock.calls.map((c) => c[0])).toContain(torrentId);
  });

  it('a profile size or language limit does not hide Suwayomi chapters (no known size or language)', async () => {
    await updateQualityProfile(h.qpId, {
      minSizeMb: 10,
      preferredLanguagesJson: JSON.stringify(['ja']),
    });
    const sid = await mkSeries('Limits', 'volume');
    await mapVolume1(sid);
    const chIds = [await suwayomiChapter(sid, 1), await suwayomiChapter(sid, 2)];
    chIds.push(await suwayomiChapter(sid, 3));
    const grabSpy = vi.spyOn(grabber, 'grabRelease').mockResolvedValue(OK);
    await runAutoGrabForSeries((await getSeries(sid))!);
    expect(grabSpy.mock.calls.map((c) => c[0])).toEqual(chIds);
  });

  it('caps grabs by maxConcurrentDownloads minus active Suwayomi downloads', async () => {
    await configureSuwayomi(3);
    // Two active Suwayomi downloads on another series.
    const other = await mkSeries('Other', 'chapter');
    for (let n = 1; n <= 2; n++) {
      const rel = await suwayomiChapter(other, n);
      await insertDownload({
        releaseId: rel,
        client: 'suwayomi',
        clientRef: `ref-${n}`,
        status: 'downloading',
      });
    }

    const sid = await mkSeries('Capped', 'chapter');
    const ids: number[] = [];
    for (let n = 1; n <= 4; n++) {
      await insertChapter({ seriesId: sid, numberText: String(n), numberSort: n });
      ids.push(await suwayomiChapter(sid, n));
    }

    const grabSpy = vi.spyOn(grabber, 'grabRelease').mockResolvedValue(OK);
    await runAutoGrabForSeries((await getSeries(sid))!);

    expect(grabSpy.mock.calls.map((c) => c[0])).toEqual([ids[0]]);
  });

  it('an imported torrent batch does not block a chapter it did not deliver', async () => {
    await configureQbt();
    const sid = await mkSeries('Imported', 'chapter');
    for (let n = 1; n <= 50; n++) {
      const chId = await insertChapter({ seriesId: sid, numberText: String(n), numberSort: n });
      if (n !== 23) {
        await insertLibraryFile({
          seriesId: sid,
          chapterId: chId,
          path: `/x/${n}.cbz`,
          sizeBytes: 1,
        });
      }
    }
    const batchId = await upsertReleaseByGuid({
      indexerId: h.indexerId,
      indexerGuid: 't-batch',
      seriesId: sid,
      title: 'Series c001-050',
      link: `magnet:?xt=urn:btih:${'b'.repeat(40)}`,
      targetKind: 'batch',
      targetLow: 1,
      targetHigh: 50,
      groupName: null,
      language: 'en',
      sizeBytes: 100,
      seeders: 5,
      leechers: 0,
      publishedAt: new Date(),
      score: 75,
    });
    await insertDownload({
      releaseId: batchId,
      client: 'qbittorrent',
      clientRef: 'b'.repeat(40),
      status: 'imported',
    });
    const ch23 = await suwayomiChapter(sid, 23);

    const grabSpy = vi.spyOn(grabber, 'grabRelease').mockResolvedValue(OK);
    await runAutoGrabForSeries((await getSeries(sid))!);
    expect(grabSpy.mock.calls.map((c) => c[0])).toEqual([ch23]);
  });

  it('no Suwayomi grabs while the link is broken', async () => {
    const sid = await mkSeries('Broken', 'chapter');
    await insertChapter({ seriesId: sid, numberText: '1', numberSort: 1 });
    await suwayomiChapter(sid, 1);
    await markLinkBroken(sid, 'gone');

    const grabSpy = vi.spyOn(grabber, 'grabRelease').mockResolvedValue(OK);
    await runAutoGrabForSeries((await getSeries(sid))!);
    expect(grabSpy).not.toHaveBeenCalled();
  });

  it('dry-run records audit decisions and does not grab', async () => {
    await autoGrabSetting.set({ dryRun: true, stallTimeoutMinutes: 30 });
    const sid = await mkSeries('Dry', 'chapter');
    const ids: number[] = [];
    for (let n = 1; n <= 2; n++) {
      await insertChapter({ seriesId: sid, numberText: String(n), numberSort: n });
      ids.push(await suwayomiChapter(sid, n));
    }

    const grabSpy = vi.spyOn(grabber, 'grabRelease');
    const r = await runAutoGrabForSeries((await getSeries(sid))!);

    expect(grabSpy).not.toHaveBeenCalled();
    expect(r.decisions).toBe(2);
    const { rows } = await queryAuditEvents(
      { action: 'auto_grab.dry_run_decision' },
      { limit: 10, offset: 0 },
    );
    const metas = rows.map(
      (row) =>
        JSON.parse(row.metadataJson ?? '{}') as {
          releaseId: number;
          reason: string;
          targets: number[];
        },
    );
    expect(metas.map((m) => m.releaseId).sort((a, b) => a - b)).toEqual(ids);
    expect(metas.every((m) => m.reason === 'suwayomi-chapter')).toBe(true);
  });

  it('after a re-link, releases of the old manga are never auto-grabbed', async () => {
    const sid = await mkSeries('Relinked', 'chapter');
    for (let n = 1; n <= 2; n++) {
      await insertChapter({ seriesId: sid, numberText: String(n), numberSort: n });
    }
    // Releases of the originally linked manga (mangaId = sid).
    for (let n = 1; n <= 2; n++) await suwayomiChapter(sid, n);
    await confirmLink(sid, {
      sourceId: '100',
      sourceName: 'Src',
      mangaId: 900_000 + sid,
      mangaTitle: 'Right',
      mangaUrl: '/manga/right',
      thumbnailUrl: null,
      chapterCount: null,
    });
    const grabSpy = vi.spyOn(grabber, 'grabRelease').mockResolvedValue(OK);
    expect((await runAutoGrabForSeries((await getSeries(sid))!)).decisions).toBe(0);
    expect(grabSpy).not.toHaveBeenCalled();

    // The new manga's release for chapter 1 is grabbed.
    const fresh = await upsertReleaseByGuid({
      indexerId: suwayomiIndexerId,
      indexerGuid: `suwayomi:${900_000 + sid}:1`,
      seriesId: sid,
      title: 'Right - Ch. 1',
      link: `suwayomi:${900_000 + sid}:1`,
      targetKind: 'chapter',
      targetLow: 1,
      targetHigh: 1,
      sizeBytes: 0,
      publishedAt: new Date(),
      score: -1000,
    });
    await runAutoGrabForSeries((await getSeries(sid))!);
    expect(grabSpy.mock.calls.map((c) => c[0])).toEqual([fresh]);
  });

  it('an imported Suwayomi chapter download does not block a torrent volume grab', async () => {
    await configureQbt();
    const sid = await mkSeries('Mixed', 'volume');
    await mapVolume1(sid);
    const torrentId = await torrentVol1(sid);
    // Chapter 1 came from Suwayomi earlier (its file since bundled away / moved).
    const ch1 = await suwayomiChapter(sid, 1);
    await insertDownload({
      releaseId: ch1,
      client: 'suwayomi',
      clientRef: `${sid}:1`,
      status: 'imported',
    });

    const grabSpy = vi.spyOn(grabber, 'grabRelease').mockResolvedValue(OK);
    await runAutoGrabForSeries((await getSeries(sid))!);
    expect(grabSpy.mock.calls.map((c) => c[0])).toContain(torrentId);
  });

  it('old chapters of a long series are reachable past the 500-release cap', async () => {
    const sid = await mkSeries('Long', 'chapter');
    const base = Date.UTC(2020, 0, 1);
    for (let n = 1; n <= 520; n++) {
      await insertChapter({ seriesId: sid, numberText: String(n), numberSort: n });
      await upsertReleaseByGuid({
        indexerId: suwayomiIndexerId,
        indexerGuid: `suwayomi:${sid}:${n}`,
        seriesId: sid,
        title: `Long - Ch. ${n}`,
        link: `suwayomi:${sid}:${n}`,
        targetKind: 'chapter',
        targetLow: n,
        targetHigh: n,
        sizeBytes: 0,
        // Newer chapters are newer uploads: the oldest sort last.
        publishedAt: new Date(base + n * 86_400_000),
        score: -1000,
      });
    }
    const grabSpy = vi.spyOn(grabber, 'grabRelease').mockResolvedValue(OK);
    await runAutoGrabForSeries((await getSeries(sid))!);
    const picked = await Promise.all(
      grabSpy.mock.calls.map(async (c) => (await getRelease(c[0]))!.targetLow),
    );
    // maxConcurrentDownloads (3) caps the cycle; the lowest chapters come first.
    expect(picked).toEqual([1, 2, 3]);
  }, 60_000);
});
