import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { seedDefaultIndexer } from '@/server/db/indexers';
import { upsertReleaseByGuid } from '@/server/db/releases';
import { insertDownload } from '@/server/db/downloads';
import { ensureSuwayomiIndexer } from '@/server/db/indexers';
import { suwayomiSetting } from '@/server/db/settings/suwayomi';
import { confirmLink } from '@/server/db/suwayomi-links';
import { getDb } from '@/server/db/client';
import { chapters } from '@/server/db/schema';
import { eq } from 'drizzle-orm';
import { GET } from '@/app/api/series/[id]/releases/route';

let h: SeedHandle;

beforeEach(async () => {
  h = await seedDb();
  await seedDefaultIndexer();
});
afterEach(() => h.cleanup());

describe('GET /api/series/[id]/releases — downloading ownership', () => {
  it('shows ownership=downloading when a pending download exists', async () => {
    const releaseId = await upsertReleaseByGuid({
      indexerId: 1,
      indexerGuid: 'g1',
      seriesId: h.seriesId,
      title: 't',
      link: 'm:1',
      targetKind: 'volume',
      targetLow: 7,
      targetHigh: 7,
      sizeBytes: 0,
      publishedAt: new Date(),
      score: 80,
    });
    await insertDownload({
      releaseId,
      client: 'qbittorrent',
      clientRef: 'abc',
      status: 'downloading',
    });
    const res = await GET(new Request(`http://t/api/series/${h.seriesId}/releases`), {
      params: Promise.resolve({ id: String(h.seriesId) }),
    });
    const body = await res.json();
    expect(body.releases).toHaveLength(1);
    expect(body.releases[0].ownership).toBe('downloading');
  });

  it('imported status does not mark downloading', async () => {
    const releaseId = await upsertReleaseByGuid({
      indexerId: 1,
      indexerGuid: 'g2',
      seriesId: h.seriesId,
      title: 't',
      link: 'm:2',
      targetKind: 'volume',
      targetLow: 99,
      targetHigh: 99,
      sizeBytes: 0,
      publishedAt: new Date(),
      score: 80,
    });
    await insertDownload({
      releaseId,
      client: 'qbittorrent',
      clientRef: 'abc',
      status: 'imported',
    });
    const res = await GET(new Request(`http://t/api/series/${h.seriesId}/releases`), {
      params: Promise.resolve({ id: String(h.seriesId) }),
    });
    const body = await res.json();
    expect(body.releases[0].ownership).not.toBe('downloading');
  });
});

describe('GET /api/series/[id]/releases - suwayomiStale', () => {
  async function suwayomiRelease(indexerId: number, guid: string): Promise<void> {
    await upsertReleaseByGuid({
      indexerId,
      indexerGuid: guid,
      seriesId: h.seriesId,
      title: guid,
      link: guid,
      targetKind: 'chapter',
      targetLow: 1,
      targetHigh: 1,
      sizeBytes: 0,
      publishedAt: new Date(),
    });
  }

  async function staleByGuid(): Promise<Record<string, boolean>> {
    const res = await GET(new Request(`http://t/api/series/${h.seriesId}/releases`), {
      params: Promise.resolve({ id: String(h.seriesId) }),
    });
    const body = (await res.json()) as {
      releases: { indexerGuid: string; suwayomiStale: boolean }[];
    };
    return Object.fromEntries(body.releases.map((r) => [r.indexerGuid, r.suwayomiStale]));
  }

  async function setup(): Promise<number> {
    await suwayomiSetting.set({
      enabled: true,
      baseUrl: 'http://suwayomi:4567',
      authMode: 'none',
      username: '',
      password: '',
      preferredSources: [],
      maxEnqueuePerSeriesPerCycle: 5,
      maxConcurrentDownloads: 3,
    });
    const sid = await ensureSuwayomiIndexer();
    await suwayomiRelease(sid, 'suwayomi:1:10');
    await suwayomiRelease(sid, 'suwayomi:2:11');
    await suwayomiRelease(1, 'torrent-1');
    return sid;
  }

  async function mapChapterToVolume(): Promise<void> {
    await getDb()
      .update(chapters)
      .set({ volumeId: h.volumeId })
      .where(eq(chapters.id, h.chapterId));
  }

  const link2 = {
    sourceId: '100',
    sourceName: 'Src',
    mangaId: 2,
    mangaTitle: 'M',
    mangaUrl: '/manga/2',
    thumbnailUrl: null,
    chapterCount: null,
  };

  it('flags releases from a manga other than the confirmed link', async () => {
    await setup();
    await mapChapterToVolume();
    await confirmLink(h.seriesId, {
      sourceId: '100',
      sourceName: 'Src',
      mangaId: 2,
      mangaTitle: 'M',
      mangaUrl: '/manga/2',
      thumbnailUrl: null,
      chapterCount: null,
    });
    expect(await staleByGuid()).toEqual({
      'suwayomi:1:10': true,
      'suwayomi:2:11': false,
      'torrent-1': false,
    });
  });

  it('flags every Suwayomi release when there is no confirmed link', async () => {
    await setup();
    expect(await staleByGuid()).toEqual({
      'suwayomi:1:10': true,
      'suwayomi:2:11': true,
      'torrent-1': false,
    });
  });

  it('flags a confirmed link whose volume series has no chapters mapped to volumes (grabber excludes it)', async () => {
    await setup();
    await confirmLink(h.seriesId, link2);
    expect(await staleByGuid()).toEqual({
      'suwayomi:1:10': true,
      'suwayomi:2:11': true,
      'torrent-1': false,
    });
  });

  it('does not flag the confirmed manga once chapters are mapped to volumes', async () => {
    await setup();
    await mapChapterToVolume();
    await confirmLink(h.seriesId, link2);
    expect((await staleByGuid())['suwayomi:2:11']).toBe(false);
  });
});
