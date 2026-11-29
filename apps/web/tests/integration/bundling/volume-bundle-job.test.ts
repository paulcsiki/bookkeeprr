import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { getDb } from '@/server/db/client';
import { jobs } from '@/server/db/schema';
import { insertSeries, updateSeriesMetadata } from '@/server/db/series';
import { insertRelease } from '@/server/db/releases';
import { insertDownload } from '@/server/db/downloads';
import { enqueueJob } from '@/server/db/jobs';
import { runOnce } from '@/server/jobs/runner';
import * as md from '@/server/integrations/mangadex/client';
import { mangadexChapterSyncDescriptor } from '@/server/jobs/kinds/mangadex-chapter-sync';
import { volumeBundleEntry } from '@/server/jobs/scheduler';
import { enqueueVolumeBundle, volumeBundleDescriptor } from '@/server/jobs/kinds/volume-bundle';
import { suwayomiSetting } from '@/server/db/settings/suwayomi';

async function configureSuwayomi(): Promise<void> {
  await suwayomiSetting.set({
    ...(await suwayomiSetting.get()),
    enabled: true,
    baseUrl: 'http://suwayomi.test',
  });
}

vi.mock('@/server/importer', () => ({
  importDownload: vi.fn(async () => ({
    imported: [{ libraryFileId: 1, path: '/x.cbz', targetKind: 'chapter', targetNumber: 1 }],
    skipped: [],
    conflicts: [],
    failed: [],
  })),
}));

import { importDescriptor } from '@/server/jobs/kinds/import';

let h: SeedHandle;

async function pendingBundleSeriesIds(): Promise<number[]> {
  const rows = await getDb()
    .select({ payloadJson: jobs.payloadJson })
    .from(jobs)
    .where(and(eq(jobs.kind, 'volume_bundle'), eq(jobs.status, 'pending')));
  return rows.map((r) => (JSON.parse(r.payloadJson) as { seriesId: number }).seriesId);
}

async function newSeries(granularity: 'volume' | 'chapter'): Promise<number> {
  return insertSeries({
    contentType: 'manga',
    anilistId: null,
    status: 'releasing',
    rootPath: `/media/comics/${granularity}`,
    qualityProfileId: h.qpId,
    titleEnglish: `S ${granularity}`,
    granularity,
  });
}

async function downloadFor(seriesId: number): Promise<number> {
  const releaseId = await insertRelease({
    indexerId: h.indexerId,
    indexerGuid: `g-${seriesId}`,
    seriesId,
    title: 'S - Ch. 1',
    link: 'suwayomi:1:1',
    targetKind: 'chapter',
    targetLow: 1,
    targetHigh: 1,
    groupName: null,
    language: 'en',
    sizeBytes: 1,
    seeders: 0,
    leechers: 0,
    publishedAt: new Date(),
    score: 0.5,
  });
  return insertDownload({
    releaseId,
    client: 'suwayomi',
    clientRef: `${seriesId}:1`,
    status: 'completed',
  });
}

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
});
afterEach(() => {
  vi.restoreAllMocks();
  h.cleanup();
});

describe('volume_bundle job', () => {
  it('is registered as a draining scheduler entry', () => {
    expect(volumeBundleEntry.descriptor).toBe(volumeBundleDescriptor);
    expect(volumeBundleDescriptor.kind).toBe('volume_bundle');
    expect(volumeBundleEntry.drain).toBe(true);
  });

  it('enqueueVolumeBundle dedupes pending jobs per series', async () => {
    const a = await newSeries('volume');
    const b = await newSeries('volume');
    expect(await enqueueVolumeBundle(a)).not.toBeNull();
    expect(await enqueueVolumeBundle(a)).toBeNull();
    expect(await enqueueVolumeBundle(b)).not.toBeNull();
    expect((await pendingBundleSeriesIds()).sort()).toEqual([a, b].sort());
  });

  it('runs bundleCompleteVolumes for the payload series', async () => {
    const s = await newSeries('volume');
    await enqueueJob('volume_bundle', { seriesId: s });
    expect(await runOnce(volumeBundleDescriptor)).toBe('ran');
    const [row] = await getDb().select().from(jobs).where(eq(jobs.kind, 'volume_bundle'));
    expect(row!.status).toBe('completed');
    expect(JSON.parse(row!.resultJson!)).toEqual({ bundled: [], cleanedUp: [] });
  });

  it('a successful import into a volume series enqueues volume_bundle; a chapter series does not', async () => {
    await configureSuwayomi();
    const vol = await newSeries('volume');
    const ch = await newSeries('chapter');
    await importDescriptor.handler({ downloadId: await downloadFor(vol) }, 1);
    await importDescriptor.handler({ downloadId: await downloadFor(ch) }, 2);
    expect(await pendingBundleSeriesIds()).toEqual([vol]);
  });

  it('a MangaDex chapter sync on a volume series enqueues volume_bundle', async () => {
    await configureSuwayomi();
    const vol = await newSeries('volume');
    const ch = await newSeries('chapter');
    await updateSeriesMetadata(vol, { mangadexId: 'md-vol' });
    await updateSeriesMetadata(ch, { mangadexId: 'md-ch' });
    vi.spyOn(md, 'getChapters').mockResolvedValue([]);
    await mangadexChapterSyncDescriptor.handler({ seriesId: vol }, 1);
    await mangadexChapterSyncDescriptor.handler({ seriesId: ch }, 2);
    expect(await pendingBundleSeriesIds()).toEqual([vol]);
  });

  it('without Suwayomi configured, neither import nor chapter sync enqueues volume_bundle', async () => {
    const vol = await newSeries('volume');
    await updateSeriesMetadata(vol, { mangadexId: 'md-vol' });
    vi.spyOn(md, 'getChapters').mockResolvedValue([]);
    await importDescriptor.handler({ downloadId: await downloadFor(vol) }, 1);
    await mangadexChapterSyncDescriptor.handler({ seriesId: vol }, 2);
    expect(await pendingBundleSeriesIds()).toEqual([]);
  });
});
