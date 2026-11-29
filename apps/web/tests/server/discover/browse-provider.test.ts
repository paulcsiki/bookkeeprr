import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import path from 'node:path';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { closeDb, getDb } from '@/server/db/client';
import * as anilistClient from '@/server/integrations/anilist/client';
import * as mal from '@/server/integrations/mal';
import { discoverTrendingSourceSetting } from '@/server/db/settings/discover';
import { malClientIdSetting } from '@/server/db/settings/mal';
import { comicVineApiKeySetting } from '@/server/db/settings/comicvine';
import { getBrowseCategory, getBrowseRows, ROW_PROVIDER } from '@/server/discover/browse';
import {
  DEFAULT_SEARCH_PROVIDERS,
  searchProvidersSetting,
} from '@/server/db/settings/search-providers';
import * as openlibrary from '@/server/integrations/openlibrary';
import {
  browseSuwayomiRows,
  suwayomiCategoryPage,
  SUWAYOMI_SOURCE_TIMEOUT_MS,
} from '@/server/discover/suwayomi';
import {
  __resetSuwayomiForTests,
  __setSuwayomiFetcherForTests,
  type SuwayomiConnection,
} from '@/server/integrations/suwayomi';
import { installFakeSuwayomi } from '../../helpers/fake-suwayomi';

let tmpDir: string;

beforeEach(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'bk-browse-provider-'));
  process.env.BOOKKEEPRR_DB_PATH = join(tmpDir, 'test.db');
  migrate(getDb(), { migrationsFolder: path.resolve(__dirname, '../../../drizzle') });
  vi.restoreAllMocks();
});

afterEach(async () => {
  vi.restoreAllMocks();
  __resetSuwayomiForTests();
  await closeDb();
  rmSync(tmpDir, { recursive: true, force: true });
  delete process.env.BOOKKEEPRR_DB_PATH;
});

const hit = {
  anilistId: 1,
  titleEnglish: 'Mock Manga',
  titleRomaji: 'Mock Manga',
  titleNative: null,
  coverUrl: null,
  status: 'releasing' as const,
  format: 'MANGA',
  startYear: 2020,
};

function stubAnilist(): void {
  vi.spyOn(anilistClient, 'trendingManga').mockResolvedValue([hit]);
  vi.spyOn(anilistClient, 'recentManga').mockResolvedValue([hit]);
  vi.spyOn(anilistClient, 'popularManga').mockResolvedValue([hit]);
}

const malHit: mal.MalMangaHit = {
  source: 'mal',
  malId: 1735,
  titles: { main: 'Naruto', en: 'Naruto' },
  coverUrl: null,
  year: 1999,
  status: 'finished',
} as unknown as mal.MalMangaHit;

describe('ROW_PROVIDER', () => {
  it('tags every non-trending row', () => {
    expect(ROW_PROVIDER['ebook-trending']).toBe('openlibrary');
    expect(ROW_PROVIDER['comic-recent']).toBe('comicvine');
    expect(ROW_PROVIDER['suwayomi-latest']).toBe('suwayomi');
    expect(ROW_PROVIDER.popular).toBe('anilist');
  });
});

describe('getBrowseRows with a provider', () => {
  it('returns only anilist-tagged rows for manga + anilist', async () => {
    stubAnilist();
    const rows = await getBrowseRows('manga', 'anilist');
    expect(rows.map((r) => r.id)).toEqual(['trending', 'popular', 'fresh']);
  });

  it('returns no rows for a provider that tags none of them', async () => {
    stubAnilist();
    expect(await getBrowseRows('manga', 'mangadex')).toEqual([]);
  });

  it('returns [] for audiobook + audnex', async () => {
    expect(await getBrowseRows('audiobook', 'audnex')).toEqual([]);
  });

  it('tags trending as mal when the setting says mal and MAL is configured', async () => {
    stubAnilist();
    await malClientIdSetting.set('cid');
    await discoverTrendingSourceSetting.set('mal');
    vi.spyOn(mal, 'getMangaRankingMal').mockResolvedValue([malHit]);

    const malRows = await getBrowseRows('manga', 'mal');
    expect(malRows.map((r) => r.id)).toEqual(['trending']);
    const aniRows = await getBrowseRows('manga', 'anilist');
    expect(aniRows.map((r) => r.id)).toEqual(['popular', 'fresh']);
  });

  it('returns no comic rows for comicvine when ComicVine is not configured', async () => {
    await comicVineApiKeySetting.set('');
    expect(await getBrowseRows('comic', 'comicvine')).toEqual([]);
  });

  it('is unchanged without a provider', async () => {
    stubAnilist();
    const rows = await getBrowseRows('manga');
    expect(rows.map((r) => r.id)).toEqual(['trending', 'popular', 'fresh']);
  });
});

describe('browse honours the Search Providers toggles', () => {
  it('skips AniList rows when AniList is off (and never calls it)', async () => {
    stubAnilist();
    await searchProvidersSetting.set({ ...DEFAULT_SEARCH_PROVIDERS, anilist: false });
    expect(await getBrowseRows('manga')).toEqual([]);
    expect(await getBrowseRows('light_novel')).toEqual([]);
    expect(anilistClient.trendingManga).not.toHaveBeenCalled();
    expect((await getBrowseCategory('manga', 'popular')).items).toEqual([]);
  });

  it('uses MyAnimeList for Trending when AniList is off and MAL is configured', async () => {
    stubAnilist();
    await malClientIdSetting.set('cid');
    vi.spyOn(mal, 'getMangaRankingMal').mockResolvedValue([malHit]);
    await searchProvidersSetting.set({ ...DEFAULT_SEARCH_PROVIDERS, anilist: false });
    expect((await getBrowseRows('manga')).map((r) => r.id)).toEqual(['trending']);
  });

  it('skips the Open Library row when Open Library is off', async () => {
    const spy = vi.spyOn(openlibrary, 'trendingBooks').mockResolvedValue([]);
    await searchProvidersSetting.set({ ...DEFAULT_SEARCH_PROVIDERS, openlibrary: false });
    expect(await getBrowseRows('ebook')).toEqual([]);
    expect(spy).not.toHaveBeenCalled();
  });
});

const conn: SuwayomiConnection = { baseUrl: 'http://suwayomi.test', authMode: 'none' } as never;
const source = { id: '11', displayName: 'Eleven', lang: 'en' };

describe('browseSuwayomiRows', () => {
  const list = { '11': { null: [{ id: 1, title: 'One' }] } };

  it('returns Popular and Latest when the source supports latest', async () => {
    const calls = installFakeSuwayomi({ search: list, chapters: {} });
    const rows = await browseSuwayomiRows(conn, { ...source, supportsLatest: true });
    expect(rows.map((r) => [r.id, r.label, r.meta])).toEqual([
      ['suwayomi-popular', 'Popular', 'Eleven · EN'],
      ['suwayomi-latest', 'Latest', 'Eleven · EN'],
    ]);
    expect(rows[0]!.items[0]).toMatchObject({
      title: 'One',
      source: 'suwayomi',
      sourceId: 'suwayomi:11:1',
    });
    expect(calls.map((c) => c.variables.type).sort()).toEqual(['LATEST', 'POPULAR']);
  });

  it('omits Latest when the source does not support it', async () => {
    const calls = installFakeSuwayomi({ search: list, chapters: {} });
    const rows = await browseSuwayomiRows(conn, { ...source, supportsLatest: false });
    expect(rows.map((r) => r.id)).toEqual(['suwayomi-popular']);
    expect(calls.every((c) => c.variables.type === 'POPULAR')).toBe(true);
  });

  it('caps each row at 12 items', async () => {
    installFakeSuwayomi({
      search: {
        '11': { null: Array.from({ length: 20 }, (_, i) => ({ id: i + 1, title: `T${i}` })) },
      },
      chapters: {},
    });
    const rows = await browseSuwayomiRows(conn, { ...source, supportsLatest: false });
    expect(rows[0]!.items).toHaveLength(12);
  });
});

describe('browseSuwayomiRows failures', () => {
  it('throws when every row fails', async () => {
    installFakeSuwayomi({ search: {}, chapters: {}, graphqlErrorSources: new Set(['11']) });
    await expect(browseSuwayomiRows(conn, { ...source, supportsLatest: true })).rejects.toThrow();
  });

  it('keeps the successful row when only Latest fails', async () => {
    __setSuwayomiFetcherForTests(async (_url, init) => {
      const body = JSON.parse(init?.body ?? '{}') as { query: string; variables: { type: string } };
      const ok = body.variables.type === 'POPULAR';
      const text = JSON.stringify(
        ok
          ? { data: { fetchSourceManga: { hasNextPage: false, mangas: [] } } }
          : { errors: [{ message: 'latest exploded' }], data: null },
      );
      return {
        ok: true,
        status: 200,
        text: async () => text,
        arrayBuffer: async () => new TextEncoder().encode(text).buffer as ArrayBuffer,
      };
    });
    const rows = await browseSuwayomiRows(conn, { ...source, supportsLatest: true });
    expect(rows.map((r) => r.id)).toEqual(['suwayomi-popular']);
  });
});

describe('suwayomiCategoryPage failures', () => {
  it('rejects with a timeout error when the source hangs', async () => {
    vi.useFakeTimers();
    try {
      __setSuwayomiFetcherForTests(() => new Promise(() => {}));
      const p = suwayomiCategoryPage(conn, '11', 'suwayomi-popular', 1, source);
      const assertion = expect(p).rejects.toThrow(/timed out/);
      await vi.advanceTimersByTimeAsync(SUWAYOMI_SOURCE_TIMEOUT_MS + 1);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('suwayomiCategoryPage', () => {
  it('passes the page and maps hasNextPage to hasMore', async () => {
    const calls = installFakeSuwayomi({
      search: { '11': { null: [{ id: 1, title: 'One' }] } },
      chapters: {},
      hasNextPage: true,
    });
    const r = await suwayomiCategoryPage(conn, '11', 'suwayomi-latest', 3, source);
    expect(r.hasMore).toBe(true);
    expect(r.items).toHaveLength(1);
    expect(calls[0]!.variables).toMatchObject({ source: '11', type: 'LATEST', page: 3 });
  });
});
