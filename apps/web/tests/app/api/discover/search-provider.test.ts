import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import path from 'node:path';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { closeDb, getDb } from '@/server/db/client';
import * as anilistCache from '@/server/integrations/anilist/cache';
import * as mangadex from '@/server/integrations/mangadex/client';
import * as malIndex from '@/server/integrations/mal';
import { malClientIdSetting } from '@/server/db/settings/mal';
import {
  DEFAULT_SEARCH_PROVIDERS,
  searchProvidersSetting,
} from '@/server/db/settings/search-providers';
import { insertSeries } from '@/server/db/series';
import { seedDefaultQualityProfile } from '@/server/db/quality-profiles';
import { enrichWithInLib, type BrowseResultItem } from '@/server/discover/browse';
import { GET, type DiscoverResult } from '@/app/api/discover/search/route';

let tmpDir: string;

beforeEach(async () => {
  delete process.env.BOOKKEEPRR_DB_PATH;
  await closeDb();
  tmpDir = mkdtempSync(join(tmpdir(), 'bk-discover-provider-'));
  process.env.BOOKKEEPRR_CONFIG_DIR = tmpDir;
  process.env.BOOKKEEPRR_DB_PATH = join(tmpDir, 'test.db');
  migrate(getDb(), { migrationsFolder: path.resolve(__dirname, '../../../../drizzle') });
  vi.restoreAllMocks();
  await malClientIdSetting.set('cid');
});

afterEach(async () => {
  vi.restoreAllMocks();
  await closeDb();
  delete process.env.BOOKKEEPRR_DB_PATH;
  rmSync(tmpDir, { recursive: true, force: true });
});

function req(qs: string): Request {
  return new Request(`http://localhost/api/discover/search?${qs}`);
}

describe('GET /api/discover/search - provider filter', () => {
  it('provider=mal queries only MAL', async () => {
    const anilistSpy = vi.spyOn(anilistCache, 'searchMangaCached').mockResolvedValue([]);
    const mdSpy = vi.spyOn(mangadex, 'searchMangaByTitle').mockResolvedValue(null);
    const malSpy = vi.spyOn(malIndex, 'searchMangaMal').mockResolvedValue([
      {
        source: 'mal',
        malId: 200,
        title: 'Only MAL',
        titles: { main: 'Only MAL', en: null, ja: null, synonyms: [], all: ['Only MAL'] },
        coverUrl: null,
        status: 'finished',
        totalVolumes: 3,
        totalChapters: null,
        year: 2020,
        mediaType: 'manga',
      },
    ]);

    const res = await GET(req('q=only&contentType=manga&provider=mal'));
    const body = (await res.json()) as { results: DiscoverResult[] };

    expect(res.status).toBe(200);
    expect(malSpy).toHaveBeenCalled();
    expect(anilistSpy).not.toHaveBeenCalled();
    expect(mdSpy).not.toHaveBeenCalled();
    expect(body.results.map((r) => r.sourceId)).toEqual(['mal:200']);
  });

  it('provider=mangadex searches MangaDex alone and returns addable results', async () => {
    const anilistSpy = vi.spyOn(anilistCache, 'searchMangaCached').mockResolvedValue([]);
    const malSpy = vi.spyOn(malIndex, 'searchMangaMal').mockResolvedValue([]);
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          result: 'ok',
          total: 2,
          data: [
            {
              id: '11111111-1111-4111-8111-111111111111',
              type: 'manga',
              attributes: {
                title: { en: 'Linked Title' },
                description: { en: 'A synopsis.' },
                status: 'ongoing',
                year: 2019,
                links: { al: '30013', mal: '13' },
              },
              relationships: [
                { id: 'c1', type: 'cover_art', attributes: { fileName: 'cover.jpg' } },
              ],
            },
            {
              id: '22222222-2222-4222-8222-222222222222',
              type: 'manga',
              attributes: {
                title: { 'ja-ro': 'Only Romaji' },
                description: [],
                status: 'completed',
                year: null,
                links: null,
              },
              relationships: [],
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    const res = await GET(req('q=title&contentType=manga&provider=mangadex'));
    const body = (await res.json()) as { results: DiscoverResult[] };

    expect(res.status).toBe(200);
    expect(anilistSpy).not.toHaveBeenCalled();
    expect(malSpy).not.toHaveBeenCalled();
    const url = new URL(String(fetchSpy.mock.calls[0]![0]));
    expect(url.pathname).toBe('/manga');
    expect(url.searchParams.get('title')).toBe('title');
    expect(url.searchParams.getAll('includes[]')).toContain('cover_art');

    expect(body.results).toHaveLength(2);
    expect(body.results[0]).toMatchObject({
      contentType: 'manga',
      source: 'mangadex',
      sourceId: 'mdex:11111111-1111-4111-8111-111111111111',
      title: 'Linked Title',
      year: 2019,
      description: 'A synopsis.',
      coverUrl:
        'https://uploads.mangadex.org/covers/11111111-1111-4111-8111-111111111111/cover.jpg.512.jpg',
      malId: 13,
      sources: {
        mangadex: '11111111-1111-4111-8111-111111111111',
        anilist: 30013,
        mal: 13,
      },
    });
    expect(body.results[1]).toMatchObject({
      source: 'mangadex',
      title: 'Only Romaji',
      coverUrl: null,
      description: null,
      malId: null,
      sources: { mangadex: '22222222-2222-4222-8222-222222222222' },
    });
  });

  it('provider=comicvine with contentType=manga is a 400', async () => {
    const res = await GET(req('q=x&contentType=manga&provider=comicvine'));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'provider does not serve this content type' });
  });

  it('a provider disabled in Search Providers is a 400', async () => {
    await searchProvidersSetting.set({ ...DEFAULT_SEARCH_PROVIDERS, mal: false });
    const res = await GET(req('q=x&contentType=manga&provider=mal'));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'provider disabled' });
  });

  it('an unknown provider is a 400 invalid query', async () => {
    const res = await GET(req('q=x&provider=nope'));
    expect(res.status).toBe(400);
  });
});

describe('GET /api/discover/search - library link', () => {
  it('carries inLibSeriesId and inLib for a result already in the library', async () => {
    const qpId = await seedDefaultQualityProfile();
    const seriesId = await insertSeries({
      titleEnglish: 'Solo Leveling',
      contentType: 'manga',
      status: 'finished',
      rootPath: '/media/manga/solo-leveling',
      qualityProfileId: qpId,
    });
    vi.spyOn(anilistCache, 'searchMangaCached').mockResolvedValue([]);
    vi.spyOn(mangadex, 'searchMangaByTitle').mockResolvedValue(null);
    vi.spyOn(malIndex, 'searchMangaMal').mockResolvedValue([
      {
        source: 'mal',
        malId: 300,
        title: 'Solo Leveling',
        titles: { main: 'Solo Leveling', en: null, ja: null, synonyms: [], all: ['Solo Leveling'] },
        coverUrl: null,
        status: 'finished',
        totalVolumes: 3,
        totalChapters: null,
        year: 2018,
        mediaType: 'manga',
      },
      {
        source: 'mal',
        malId: 301,
        title: 'Not Owned',
        titles: { main: 'Not Owned', en: null, ja: null, synonyms: [], all: ['Not Owned'] },
        coverUrl: null,
        status: 'finished',
        totalVolumes: 1,
        totalChapters: null,
        year: 2019,
        mediaType: 'manga',
      },
    ]);

    const res = await GET(req('q=solo&contentType=manga&provider=mal'));
    const body = (await res.json()) as { results: DiscoverResult[] };

    const owned = body.results.find((r) => r.sourceId === 'mal:300');
    const other = body.results.find((r) => r.sourceId === 'mal:301');
    expect(owned?.inLib).toBe(true);
    expect(owned?.inLibSeriesId).toBe(seriesId);
    expect(other?.inLib).toBe(false);
    expect(other?.inLibSeriesId).toBeNull();
  });

  it('browse enrichment sets inLibSeriesId the same way', async () => {
    const qpId = await seedDefaultQualityProfile();
    const seriesId = await insertSeries({
      titleEnglish: 'Saga',
      contentType: 'comic',
      status: 'releasing',
      rootPath: '/media/comics/saga',
      qualityProfileId: qpId,
    });
    const item = (title: string): BrowseResultItem => ({
      contentType: 'comic',
      sourceId: `cv:${title}`,
      title,
      year: null,
      author: null,
      coverUrl: null,
      source: 'comicvine',
      detail: null,
      inLib: false,
      inLibSeriesId: null,
    });
    const [a, b] = await enrichWithInLib([item('Saga'), item('Other')]);
    expect(a).toMatchObject({ inLib: true, inLibSeriesId: seriesId });
    expect(b).toMatchObject({ inLib: false, inLibSeriesId: null });
  });
});
