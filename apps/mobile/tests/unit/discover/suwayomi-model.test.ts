import { DiscoverSourcesResponse } from '@/api/hooks/useDiscoverSources';
import {
  discoverSearchQs,
  mergeSearchPages,
  suwayomiParts,
  toDiscoverResultItem,
} from '@/api/hooks/useDiscoverSearch';
import { providerOptions, sourceRows } from '@/features/discover/model';
import {
  buildSuwayomiAddBody,
  candidateFacts,
  createLinkOutcome,
  fallbackInput,
  linkBody,
  liveSource,
  matchParams,
  noPreferredSources,
  sourceLabel,
  sourceLangs,
  sourceSections,
  suwayomiFacts,
} from '@/features/discover/suwayomi/model';
import { SW_SOURCES, candidate, swResult } from '../../mocks/suwayomi-discover';

const META = {
  sources: [
    { id: 'anilist', label: 'AniList', configured: true, enabled: true },
    { id: 'mangadex', label: 'MangaDex', configured: true, enabled: true },
    { id: 'comicvine', label: 'ComicVine', configured: true, enabled: true },
    { id: 'openlibrary', label: 'OpenLibrary', configured: true, enabled: true },
  ],
};

describe('sources schema', () => {
  it('parses without the suwayomi block (member, unconfigured, older server)', () => {
    const r = DiscoverSourcesResponse.parse(META);
    expect(r.suwayomi).toBeUndefined();
  });
  it('keeps the suwayomi block with its sources and error', () => {
    const r = DiscoverSourcesResponse.parse({ ...META, suwayomi: { sources: SW_SOURCES } });
    expect(r.suwayomi?.sources).toHaveLength(3);
    expect(r.suwayomi?.sources[0]).toMatchObject({ preferredRank: 0, supportsLatest: true });
    const down = DiscoverSourcesResponse.parse({
      ...META,
      suwayomi: { sources: [], error: 'connect ECONNREFUSED' },
    });
    expect(down.suwayomi?.error).toBe('connect ECONNREFUSED');
  });
});

describe('providerOptions', () => {
  const rows = sourceRows(DiscoverSourcesResponse.parse(META).sources, []);
  it('adds Suwayomi last for manga and comics when offered', () => {
    expect(providerOptions(rows, 'manga', true).map((o) => o.id)).toEqual([
      'anilist',
      'mangadex',
      'suwayomi',
    ]);
    expect(providerOptions(rows, 'comic', true).map((o) => o.id)).toEqual([
      'comicvine',
      'suwayomi',
    ]);
  });
  it('never for other types, and not when not offered', () => {
    for (const t of ['novel', 'ebook', 'audio'] as const) {
      expect(providerOptions(rows, t, true).some((o) => o.id === 'suwayomi')).toBe(false);
    }
    expect(providerOptions(rows, 'manga').some((o) => o.id === 'suwayomi')).toBe(false);
  });
});

describe('discoverSearchQs', () => {
  it('sends sourceId with Suwayomi and page from the second page', () => {
    const qs = new URLSearchParams(
      discoverSearchQs({
        q: 'frieren',
        contentType: 'manga',
        provider: 'suwayomi',
        sourceId: '7',
        page: 2,
      }),
    );
    expect(Object.fromEntries(qs)).toEqual({
      q: 'frieren',
      contentType: 'manga',
      provider: 'suwayomi',
      sourceId: '7',
      page: '2',
    });
  });
  it('omits sourceId for preferred sources, page 1, and other providers', () => {
    expect(
      discoverSearchQs({
        q: 'x',
        contentType: 'comic',
        provider: 'suwayomi',
        sourceId: null,
        page: 1,
      }),
    ).toBe('q=x&contentType=comic&provider=suwayomi');
    expect(
      discoverSearchQs({ q: 'x', contentType: 'novel', provider: 'anilist', sourceId: '7' }),
    ).toBe('q=x&contentType=light_novel&provider=anilist');
  });
});

describe('Suwayomi results', () => {
  it('covers go through the thumbnail proxy on the server; the raw path stays for the link', () => {
    const r = toDiscoverResultItem(swResult(101, 'Frieren'), 'https://srv');
    expect(r.coverUrl).toBe(
      'https://srv/api/suwayomi/thumbnail?u=%2Fapi%2Fv1%2Fmanga%2F101%2Fthumbnail',
    );
    expect(r.suwayomi).toMatchObject({ mangaId: 101, thumbnailUrl: '/api/v1/manga/101/thumbnail' });
    expect(suwayomiParts({ coverUrl: 'https://x/y.jpg' }, 'https://srv')).toEqual({
      coverUrl: 'https://x/y.jpg',
      suwayomi: null,
    });
  });
  it('merges pages without duplicates', () => {
    const a = toDiscoverResultItem(swResult(1, 'A'), 'https://srv');
    const b = toDiscoverResultItem(swResult(2, 'B'), 'https://srv');
    const m = mergeSearchPages([
      { results: [a], tookMs: 5, providerErrors: [] },
      { results: [a, b], tookMs: 7, providerErrors: [] },
    ]);
    expect(m.results.map((r) => r.title)).toEqual(['A', 'B']);
    expect(m.tookMs).toBe(12);
  });
});

describe('source picker lists', () => {
  it('preferred in rank order, then others by name; text and language filter', () => {
    const all = sourceSections(SW_SOURCES, '', null);
    expect(all.preferred.map((s) => s.displayName)).toEqual(['MangaDex']);
    expect(all.other.map((s) => s.displayName)).toEqual(['Comick', 'Hentai Place']);
    expect(sourceSections(SW_SOURCES, 'com', null).other.map((s) => s.id)).toEqual(['7']);
    expect(sourceSections(SW_SOURCES, '', 'ja').other.map((s) => s.id)).toEqual(['9']);
    expect(sourceLangs(SW_SOURCES)).toEqual(['en', 'ja']);
  });
  it('labels, the live source and the no-preferred check', () => {
    expect(sourceLabel(SW_SOURCES, null)).toBe('All preferred sources');
    expect(sourceLabel(SW_SOURCES, '7')).toBe('Comick · EN');
    expect(liveSource(SW_SOURCES, 'gone')).toBeNull();
    expect(liveSource(undefined, '7')).toBe('7');
    expect(noPreferredSources(SW_SOURCES)).toBe(false);
    expect(noPreferredSources(SW_SOURCES.slice(1))).toBe(true);
  });
  it('facts line', () => {
    expect(suwayomiFacts('MangaDex', 'en')).toBe('MangaDex · EN');
    expect(suwayomiFacts('MangaDex', 'en', 120)).toBe('MangaDex · EN · 120 chapters');
  });
});

describe('match and add body', () => {
  const result = toDiscoverResultItem(swResult(101, 'Frieren'), 'https://srv');
  const params = matchParams(result, 'manga', { chapterCount: 120, status: 'COMPLETED' })!;

  it('candidate facts are mono ids', () => {
    const c = toDiscoverResultItem(candidate('154587', 'Frieren'), 'https://srv');
    expect(candidateFacts(c)).toBe('2020 · anilist:154587 · mdex:b0b721…');
  });

  it('adds suwayomiLink to a candidate body', () => {
    const c = toDiscoverResultItem(candidate('154587', 'Frieren'), 'https://srv');
    const body = buildSuwayomiAddBody(c, linkBody(params), 3, null, { granularity: 'chapter' });
    expect(body).toMatchObject({
      contentType: 'manga',
      anilistId: 154587,
      granularity: 'chapter',
      qualityProfileId: 3,
      suwayomiLink: {
        sourceId: SW_SOURCES[0]!.id,
        sourceName: 'MangaDex',
        mangaId: 101,
        mangaTitle: 'Frieren',
        mangaUrl: '/title/101',
        thumbnailUrl: '/api/v1/manga/101/thumbnail',
        chapterCount: 120,
      },
    });
    expect(body.description).toBeUndefined();
  });

  it('the fallback uses the source details: no ids, mapped status, proxied cover, synopsis', () => {
    const body = buildSuwayomiAddBody(fallbackInput(params), linkBody(params), 3);
    expect(body.anilistId).toBeUndefined();
    expect(body.malId).toBeUndefined();
    expect(body.mangadexId).toBeUndefined();
    expect(body).toMatchObject({
      contentType: 'manga',
      titleEnglish: 'Frieren',
      status: 'finished',
      coverUrl: '/api/suwayomi/thumbnail?u=%2Fapi%2Fv1%2Fmanga%2F101%2Fthumbnail',
      description: 'From the source.',
      suwayomiLink: { mangaId: 101 },
    });
    expect(fallbackInput({ ...params, status: 'ONGOING' }).status).toBe('releasing');
  });

  it('reads the create echo', () => {
    expect(
      createLinkOutcome({
        id: 1,
        suwayomiLink: { ok: true, pollJobId: 9, needsGranularityChoice: false },
      }),
    ).toEqual({ kind: 'linked', pollJobId: 9 });
    expect(
      createLinkOutcome({
        id: 1,
        suwayomiLink: { ok: false, error: 'needs-granularity-choice', ownedVolumeFiles: 3 },
      }),
    ).toEqual({ kind: 'granularity', ownedVolumeFiles: 3 });
    expect(
      createLinkOutcome({ id: 1, suwayomiLink: { ok: false, error: 'already linked' } }),
    ).toEqual({ kind: 'refused', error: 'already linked' });
    expect(createLinkOutcome({ id: 1 })).toEqual({
      kind: 'refused',
      error: 'no link result returned',
    });
  });
});
