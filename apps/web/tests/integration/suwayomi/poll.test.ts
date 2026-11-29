import { afterEach, beforeEach, describe, expect, it, type MockInstance } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import {
  __resetSuwayomiForTests,
  __setSuwayomiFetcherForTests,
} from '@/server/integrations/suwayomi';
import { suwayomiSetting } from '@/server/db/settings/suwayomi';
import { ensureSuwayomiIndexer, getIndexer, updateIndexer } from '@/server/db/indexers';
import { insertSeries, getSeries } from '@/server/db/series';
import { insertVolume } from '@/server/db/volumes';
import { insertChapter, listChaptersBySeries } from '@/server/db/chapters';
import { upsertReleaseByGuid, listReleasesBySeries } from '@/server/db/releases';
import { insertLibraryFile } from '@/server/db/library-files';
import { confirmLink, getLink } from '@/server/db/suwayomi-links';
import { runAutoGrabForSeries } from '@/server/auto-grab/run';
import * as grabber from '@/server/grabber';
import { vi } from 'vitest';
import {
  pollSuwayomiSeries,
  runSuwayomiPoll,
  suwayomiScore,
  SUWAYOMI_LINK_POLL_INTERVAL_MS,
} from '@/server/suwayomi/poll';
import { getDb } from '@/server/db/client';
import { releases as releasesTable, suwayomiLinks } from '@/server/db/schema';
import { markLinkPolled } from '@/server/db/suwayomi-links';
import { eq } from 'drizzle-orm';
import { indexerPollDescriptor } from '@/server/jobs/kinds/indexer-poll';
import { indexerPollFanoutDescriptor } from '@/server/jobs/kinds/indexer-poll-fanout';
import { PATCH } from '@/app/api/indexers/[id]/route';
import { insertUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { hashPassword } from '@/server/auth/password';

type Ch = {
  id: number;
  n: number;
  scanlator?: string | null;
  uploadDate?: string | null;
};

let h: SeedHandle;
let mode: { chapters: Ch[]; error?: string; throwNetwork?: boolean; shape?: 'bad' | 'null' };
let fetches: number;
/** When set, every fetch waits for it (to hold a poll open mid-run). */
let gate: Promise<void> | null;

const CONN = {
  baseUrl: 'http://suwayomi:4567',
  authMode: 'none' as const,
  username: '',
  password: '',
};

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  fetches = 0;
  gate = null;
  mode = { chapters: [] };
  __setSuwayomiFetcherForTests(async () => {
    fetches++;
    if (gate) await gate;
    if (mode.throwNetwork) throw new Error('ECONNREFUSED');
    const body = mode.error
      ? { errors: [{ message: mode.error }], data: null }
      : mode.shape === 'null'
        ? { data: { fetchMangaAndChapters: null } }
        : mode.shape === 'bad'
          ? { data: { fetchMangaAndChapters: { chapters: 'nope' } } }
          : {
              data: {
                fetchMangaAndChapters: {
                  chapters: mode.chapters.map((c) => ({
                    id: c.id,
                    mangaId: 7,
                    name: `Ch. ${c.n}`,
                    chapterNumber: c.n,
                    scanlator: c.scanlator ?? null,
                    uploadDate: c.uploadDate === undefined ? '1794527910000' : c.uploadDate,
                    sourceOrder: c.id,
                    isDownloaded: false,
                    pageCount: -1,
                    url: `/c/${c.id}`,
                    realUrl: null,
                  })),
                },
              },
            };
    const text = JSON.stringify(body);
    return {
      ok: true,
      status: 200,
      text: async () => text,
      arrayBuffer: async () => new TextEncoder().encode(text).buffer as ArrayBuffer,
    };
  });
});
afterEach(() => {
  __resetSuwayomiForTests();
  h.cleanup();
});

async function configure(enabled = true): Promise<void> {
  await suwayomiSetting.set({
    enabled,
    baseUrl: CONN.baseUrl,
    authMode: 'none',
    username: '',
    password: '',
    preferredSources: [],
    maxEnqueuePerSeriesPerCycle: 5,
    maxConcurrentDownloads: 3,
  });
}

async function mkLinked(
  opts: { granularity?: 'volume' | 'chapter'; monitoring?: 'all' | 'none'; title?: string } = {},
): Promise<number> {
  const id = await insertSeries({
    contentType: 'manga',
    status: 'releasing',
    rootPath: `/media/manga/${opts.title ?? 'Test Manga'}`,
    qualityProfileId: h.qpId,
    titleEnglish: opts.title ?? 'Test Manga',
    granularity: opts.granularity ?? 'chapter',
    monitoring: opts.monitoring ?? 'all',
  });
  await confirmLink(id, {
    sourceId: '100',
    sourceName: 'Src',
    mangaId: 7,
    mangaTitle: 'Test Manga',
    mangaUrl: '/manga/7',
    thumbnailUrl: null,
    chapterCount: null,
  });
  return id;
}

describe('suwayomiScore', () => {
  it('is -1000 plus the owned count for the scanlator', () => {
    const m = new Map([['B', 3]]);
    expect(suwayomiScore('B', m)).toBe(-997);
    expect(suwayomiScore('A', m)).toBe(-1000);
    expect(suwayomiScore(null, m)).toBe(-1000);
  });
});

describe('pollSuwayomiSeries', () => {
  it('turns chapters into releases with the exact fields', async () => {
    const indexerId = await ensureSuwayomiIndexer();
    const sid = await mkLinked();
    mode.chapters = [{ id: 11, n: 1, scanlator: 'GroupA', uploadDate: '1794527910000' }];
    const link = (await getLink(sid))!;
    const series = (await getSeries(sid))!;
    const r = await pollSuwayomiSeries(indexerId, link, series, CONN);
    expect(r.releasesUpserted).toBe(1);
    const [rel] = await listReleasesBySeries(sid);
    expect(rel).toMatchObject({
      indexerId,
      indexerGuid: 'suwayomi:7:11',
      link: 'suwayomi:7:11',
      title: 'Test Manga - Ch. 1 [GroupA]',
      targetKind: 'chapter',
      targetLow: 1,
      targetHigh: 1,
      groupName: 'GroupA',
      sizeBytes: 0,
      seeders: 0,
      leechers: 0,
      language: 'en',
      score: -1000,
    });
    expect(rel!.publishedAt.getTime()).toBe(1794527910000);
  });

  it('creates missing chapters with null volume_id and keeps existing volume_id', async () => {
    const indexerId = await ensureSuwayomiIndexer();
    const sid = await mkLinked();
    const vol = await insertVolume({ seriesId: sid, number: 1, title: 'v1' });
    await insertChapter({ seriesId: sid, numberText: '1', numberSort: 1, volumeId: vol });
    mode.chapters = [
      { id: 11, n: 1 },
      { id: 12, n: 2 },
    ];
    await pollSuwayomiSeries(indexerId, (await getLink(sid))!, (await getSeries(sid))!, CONN);
    const chs = await listChaptersBySeries(sid);
    expect(chs.map((c) => [c.numberSort, c.volumeId])).toEqual([
      [1, vol],
      [2, null],
    ]);
  });

  it('scores the dominant owned scanlator higher among duplicates', async () => {
    const indexerId = await ensureSuwayomiIndexer();
    const sid = await mkLinked();
    for (let i = 1; i <= 3; i++) {
      const relId = await upsertReleaseByGuid({
        indexerId,
        indexerGuid: `old-${i}`,
        seriesId: sid,
        title: `old ${i}`,
        link: `old-${i}`,
        targetKind: 'chapter',
        targetLow: i,
        targetHigh: i,
        groupName: 'B',
        sizeBytes: 0,
        publishedAt: new Date(),
      });
      const chId = await insertChapter({ seriesId: sid, numberText: String(i), numberSort: i });
      await insertLibraryFile({
        seriesId: sid,
        chapterId: chId,
        path: `/m/${i}.cbz`,
        sizeBytes: 1,
        sourceReleaseId: relId,
      });
    }
    mode.chapters = [
      { id: 21, n: 12, scanlator: 'A' },
      { id: 22, n: 12, scanlator: 'B' },
    ];
    await pollSuwayomiSeries(indexerId, (await getLink(sid))!, (await getSeries(sid))!, CONN);
    const rels = await listReleasesBySeries(sid);
    const a = rels.find((r) => r.indexerGuid === 'suwayomi:7:21')!;
    const b = rels.find((r) => r.indexerGuid === 'suwayomi:7:22')!;
    expect(b.score).toBe(-997);
    expect(a.score).toBe(-1000);
  });

  it('marks the link broken when the manga is not found and upserts nothing', async () => {
    const indexerId = await ensureSuwayomiIndexer();
    const sid = await mkLinked();
    mode.shape = 'null';
    const r = await pollSuwayomiSeries(
      indexerId,
      (await getLink(sid))!,
      (await getSeries(sid))!,
      CONN,
    );
    expect(r.releasesUpserted).toBe(0);
    expect((await getLink(sid))!.status).toBe('broken');
    expect(await listReleasesBySeries(sid)).toHaveLength(0);
  });
});

describe('only a missing manga marks a link broken', () => {
  async function run(setup: () => void): Promise<{ broken: boolean; threw: boolean }> {
    const indexerId = await ensureSuwayomiIndexer();
    const sid = await mkLinked();
    setup();
    let threw = false;
    try {
      await pollSuwayomiSeries(indexerId, (await getLink(sid))!, (await getSeries(sid))!, CONN);
    } catch {
      threw = true;
    }
    return { broken: (await getLink(sid))!.status === 'broken', threw };
  }

  it('a source timeout / page not found GraphQL error does not', async () => {
    const r = await run(() => {
      mode.error =
        'Exception while fetching data (/fetchMangaAndChapters) : Source timeout, page not found';
    });
    expect(r).toEqual({ broken: false, threw: true });
  });

  it.each(['Page not found', '404 Not Found'])('a path-prefixed "%s" error does not', async (m) => {
    const r = await run(() => {
      mode.error = `Exception while fetching data (/fetchMangaAndChapters) : ${m}`;
    });
    expect(r).toEqual({ broken: false, threw: true });
  });

  it('a "Source ... not found" error does not', async () => {
    const r = await run(() => {
      mode.error = 'Exception while fetching data (/fetchMangaAndChapters) : Source 123 not found';
    });
    expect(r).toEqual({ broken: false, threw: true });
  });

  it('a zod shape error does not', async () => {
    const r = await run(() => {
      mode.chapters = [{ id: 1, n: 1 }];
      mode.shape = 'bad';
    });
    expect(r).toEqual({ broken: false, threw: true });
  });

  it('a null manga does', async () => {
    const r = await run(() => {
      mode.shape = 'null';
    });
    expect(r).toEqual({ broken: true, threw: false });
  });
});

describe('re-polling', () => {
  it('keeps publishedAt for chapters without an upload date', async () => {
    const indexerId = await ensureSuwayomiIndexer();
    const sid = await mkLinked();
    mode.chapters = [{ id: 1, n: 1, uploadDate: null }];
    const poll = async (): Promise<void> => {
      await pollSuwayomiSeries(indexerId, (await getLink(sid))!, (await getSeries(sid))!, CONN);
    };
    await poll();
    const first = (await listReleasesBySeries(sid))[0]!.publishedAt.getTime();
    await new Promise((r) => setTimeout(r, 15));
    await poll();
    expect((await listReleasesBySeries(sid))[0]!.publishedAt.getTime()).toBe(first);
  });
});

describe('auto-grab and suwayomi releases', () => {
  it('never hands suwayomi releases to grabRelease', async () => {
    const indexerId = await ensureSuwayomiIndexer();
    const sid = await mkLinked();
    mode.chapters = [{ id: 1, n: 1 }];
    await pollSuwayomiSeries(indexerId, (await getLink(sid))!, (await getSeries(sid))!, CONN);
    const spy = vi.spyOn(grabber, 'grabRelease');
    const r = await runAutoGrabForSeries((await getSeries(sid))!);
    expect(r.decisions).toBe(0);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('indexer_poll for the suwayomi row', () => {
  it('skips unmonitored series and unmapped volume series without fetching', async () => {
    await configure();
    const indexerId = await ensureSuwayomiIndexer();
    await mkLinked({ monitoring: 'none', title: 'Off' });
    await mkLinked({ granularity: 'volume', title: 'Vol' });
    mode.chapters = [{ id: 1, n: 1 }];
    const r = await indexerPollDescriptor.handler({ indexerId }, 0);
    expect(r.seriesProcessed).toBe(0);
    expect(fetches).toBe(0);
  });

  it('polls monitored linked series and records lastRssAt', async () => {
    await configure();
    const indexerId = await ensureSuwayomiIndexer();
    const sid = await mkLinked();
    mode.chapters = [
      { id: 1, n: 1 },
      { id: 2, n: 2 },
    ];
    const r = await indexerPollDescriptor.handler({ indexerId }, 0);
    expect(r).toMatchObject({ seriesProcessed: 1, releasesUpserted: 2, errors: [] });
    expect(await listReleasesBySeries(sid)).toHaveLength(2);
    expect((await getIndexer(indexerId))!.lastRssAt).not.toBeNull();
  });

  it('polls a configured Suwayomi even when the row is disabled', async () => {
    await configure();
    const indexerId = await ensureSuwayomiIndexer();
    await updateIndexer(indexerId, { enabled: false });
    await mkLinked();
    mode.chapters = [{ id: 1, n: 1 }];
    const r = await indexerPollDescriptor.handler({ indexerId }, 0);
    expect(r.releasesUpserted).toBe(1);
  });

  it('does nothing when Suwayomi is not configured even if the row is enabled', async () => {
    await configure(false);
    const indexerId = await ensureSuwayomiIndexer();
    await updateIndexer(indexerId, { enabled: true });
    await mkLinked();
    mode.chapters = [{ id: 1, n: 1 }];
    const r = await indexerPollDescriptor.handler({ indexerId }, 0);
    expect(r.seriesProcessed).toBe(0);
    expect(fetches).toBe(0);
  });

  it('aborts the run on unreachable without breaking links', async () => {
    await configure();
    const indexerId = await ensureSuwayomiIndexer();
    const a = await mkLinked({ title: 'A' });
    await mkLinked({ title: 'B' });
    mode.throwNetwork = true;
    const r = await indexerPollDescriptor.handler({ indexerId }, 0);
    expect(r.errors).toHaveLength(1);
    expect(fetches).toBe(1);
    expect((await getLink(a))!.status).toBe('confirmed');
  });

  it('records other errors and continues', async () => {
    await configure();
    const indexerId = await ensureSuwayomiIndexer();
    await mkLinked({ title: 'A' });
    await mkLinked({ title: 'B' });
    mode.error = 'something exploded';
    const r = await indexerPollDescriptor.handler({ indexerId }, 0);
    expect(r.errors).toHaveLength(2);
    expect(fetches).toBe(2);
  });
});

describe('poll cadence and overlap', () => {
  // Count only source scrapes: auto-grab after a poll is not under test here.
  beforeEach(() => {
    vi.spyOn(grabber, 'grabRelease').mockResolvedValue({
      ok: true,
      result: { downloadId: 1, clientRef: 'x', qbtHash: 'x' },
    });
  });
  afterEach(() => vi.restoreAllMocks());

  async function backdateChecked(sid: number, ms: number): Promise<void> {
    await getDb()
      .update(suwayomiLinks)
      .set({ lastCheckedAt: new Date(Date.now() - ms), confirmedAt: new Date(Date.now() - ms - 1) })
      .where(eq(suwayomiLinks.seriesId, sid));
  }

  it('the per-link interval is hours, not the indexer poll interval', () => {
    expect(SUWAYOMI_LINK_POLL_INTERVAL_MS).toBeGreaterThanOrEqual(60 * 60 * 1000);
  });

  it('a link is scraped once, then not again until its interval has passed', async () => {
    await configure();
    const indexerId = await ensureSuwayomiIndexer();
    const sid = await mkLinked();
    mode.chapters = [{ id: 1, n: 1 }];
    expect((await runSuwayomiPoll(indexerId, CONN)).seriesProcessed).toBe(1);
    expect(fetches).toBe(1);
    expect((await runSuwayomiPoll(indexerId, CONN)).seriesProcessed).toBe(0);
    expect(fetches).toBe(1);
    await backdateChecked(sid, SUWAYOMI_LINK_POLL_INTERVAL_MS + 1000);
    expect((await runSuwayomiPoll(indexerId, CONN)).seriesProcessed).toBe(1);
    expect(fetches).toBe(2);
  });

  it('a re-confirmed (re-linked) link is due at once', async () => {
    await configure();
    const indexerId = await ensureSuwayomiIndexer();
    const sid = await mkLinked();
    mode.chapters = [{ id: 1, n: 1 }];
    await runSuwayomiPoll(indexerId, CONN);
    await confirmLink(sid, {
      sourceId: '100',
      sourceName: 'Src',
      mangaId: 8,
      mangaTitle: 'Other',
      mangaUrl: '/manga/8',
      thumbnailUrl: null,
      chapterCount: null,
    });
    expect((await runSuwayomiPoll(indexerId, CONN)).seriesProcessed).toBe(1);
    expect(fetches).toBe(2);
  });

  it('stops starting links once the time budget is spent; the rest go next run', async () => {
    await configure();
    const indexerId = await ensureSuwayomiIndexer();
    await mkLinked({ title: 'A' });
    await mkLinked({ title: 'B' });
    mode.chapters = [{ id: 1, n: 1 }];
    expect((await runSuwayomiPoll(indexerId, CONN, { budgetMs: 0 })).seriesProcessed).toBe(1);
    expect((await runSuwayomiPoll(indexerId, CONN, { budgetMs: 0 })).seriesProcessed).toBe(1);
    expect((await runSuwayomiPoll(indexerId, CONN, { budgetMs: 0 })).seriesProcessed).toBe(0);
    expect(fetches).toBe(2);
  });

  it('an overlapping run is skipped and lastRssAt is stamped when a run starts', async () => {
    await configure();
    const indexerId = await ensureSuwayomiIndexer();
    await mkLinked();
    mode.chapters = [{ id: 1, n: 1 }];
    let release!: () => void;
    gate = new Promise<void>((r) => (release = r));
    const first = indexerPollDescriptor.handler({ indexerId }, 0);
    while (fetches === 0) await new Promise((r) => setTimeout(r, 5));
    // The first run is mid-scrape: lastRssAt is already stamped (no re-enqueue)...
    expect((await getIndexer(indexerId))!.lastRssAt).not.toBeNull();
    // ...and a second run (fanout or job retry) does nothing.
    const second = await indexerPollDescriptor.handler({ indexerId }, 0);
    expect(second).toMatchObject({ seriesProcessed: 0, skipped: 'already-running' });
    expect(fetches).toBe(1);
    release();
    expect((await first).seriesProcessed).toBe(1);
  });
});

describe('auto-grab on every poll run, scraped or not', () => {
  let grabSpy: MockInstance<typeof grabber.grabRelease>;
  beforeEach(() => {
    grabSpy = vi.spyOn(grabber, 'grabRelease').mockResolvedValue({
      ok: true,
      result: { downloadId: 1, clientRef: 'x', qbtHash: 'x' },
    });
  });
  afterEach(() => vi.restoreAllMocks());

  /** A linked series with releases for chapters 1-2 already stored and a fresh check. */
  async function storedNotDue(): Promise<{ sid: number; indexerId: number; ids: number[] }> {
    await configure();
    const indexerId = await ensureSuwayomiIndexer();
    const sid = await mkLinked();
    mode.chapters = [
      { id: 1, n: 1 },
      { id: 2, n: 2 },
    ];
    const link = (await getLink(sid))!;
    await pollSuwayomiSeries(indexerId, link, (await getSeries(sid))!, CONN);
    await markLinkPolled(sid, link.mangaId);
    // Make the link plainly not due: checked just now, confirmed long before.
    await getDb()
      .update(suwayomiLinks)
      .set({ confirmedAt: new Date(Date.now() - 24 * 60 * 60 * 1000) })
      .where(eq(suwayomiLinks.seriesId, sid));
    fetches = 0;
    const ids = (await listReleasesBySeries(sid))
      .sort((a, b) => (a.targetLow ?? 0) - (b.targetLow ?? 0))
      .map((r) => r.id);
    return { sid, indexerId, ids };
  }

  it('a link that is not due for a scrape still gets its missing chapters grabbed, without a fetch', async () => {
    const { indexerId, ids } = await storedNotDue();
    const r = await runSuwayomiPoll(indexerId, CONN);
    expect(fetches).toBe(0);
    expect(r.seriesProcessed).toBe(0);
    expect(grabSpy.mock.calls.map((c) => c[0])).toEqual(ids);
  });

  it('a failed chapter is grabbable again after its backoff window, not after the scrape interval', async () => {
    const { indexerId, ids } = await storedNotDue();
    // Chapter 1 failed once: 5 minute window.
    await getDb()
      .update(releasesTable)
      .set({ grabAttempts: 1, grabFailedAt: new Date(Date.now() - 60_000) })
      .where(eq(releasesTable.id, ids[0]!));
    await runSuwayomiPoll(indexerId, CONN);
    expect(grabSpy.mock.calls.map((c) => c[0])).toEqual([ids[1]]);

    grabSpy.mockClear();
    await getDb()
      .update(releasesTable)
      .set({ grabFailedAt: new Date(Date.now() - 6 * 60_000) })
      .where(eq(releasesTable.id, ids[0]!));
    await runSuwayomiPoll(indexerId, CONN);
    expect(fetches).toBe(0);
    expect(grabSpy.mock.calls.map((c) => c[0])).toContain(ids[0]);
  });

  it('no grab pass while Suwayomi is unreachable for a due scrape', async () => {
    const { indexerId } = await storedNotDue();
    await mkLinked({ title: 'Due' }); // never checked: due, scrape fails
    mode.throwNetwork = true;
    await runSuwayomiPoll(indexerId, CONN);
    expect(grabSpy).not.toHaveBeenCalled();
  });
});

describe('fanout', () => {
  it('does not enqueue the suwayomi row while Suwayomi is unconfigured', async () => {
    await configure(false);
    const indexerId = await ensureSuwayomiIndexer();
    const r = await indexerPollFanoutDescriptor.handler({}, 0);
    expect(r.enqueuedIds).not.toContain(indexerId);
  });

  it('enqueues the suwayomi row on its interval', async () => {
    await configure();
    const indexerId = await ensureSuwayomiIndexer();
    const r = await indexerPollFanoutDescriptor.handler({}, 0);
    expect(r.enqueuedIds).toContain(indexerId);
  });
});

describe('PATCH /api/indexers/[id] on the suwayomi row', () => {
  it('refuses to change enabled with 409', async () => {
    const indexerId = await ensureSuwayomiIndexer();
    const admin = await insertUser({
      username: 'admin',
      passwordHash: await hashPassword('hunter22'),
      role: 'admin',
      mustChangePassword: false,
    });
    const s = await createSession({ userId: admin.id, userAgent: null, ipAddress: null });
    const res = await PATCH(
      new Request('http://localhost/api/indexers/x', {
        method: 'PATCH',
        headers: { cookie: `bookkeeprr_session=${s.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ enabled: true }),
      }),
      { params: Promise.resolve({ id: String(indexerId) }) },
    );
    expect(res.status).toBe(409);
  });
});
