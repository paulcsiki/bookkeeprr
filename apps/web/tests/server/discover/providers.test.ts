import { describe, expect, it } from 'vitest';
import { DEFAULT_SEARCH_PROVIDERS } from '@/server/db/settings/search-providers';
import {
  METADATA_PROVIDERS,
  PROVIDER_CONTENT_TYPES,
  providerServes,
  restrictProviders,
} from '@/server/discover/providers';

describe('providerServes', () => {
  it('reports whether a provider serves a content type', () => {
    expect(providerServes('comicvine', 'manga')).toBe(false);
    expect(providerServes('suwayomi', 'comic')).toBe(true);
    expect(providerServes('anilist', 'light_novel')).toBe(true);
  });

  it("serves every provider for 'all'", () => {
    expect(providerServes('mal', 'all')).toBe(true);
    expect(providerServes('suwayomi', 'all')).toBe(true);
  });

  it('declares content types for every metadata provider and suwayomi', () => {
    for (const p of METADATA_PROVIDERS) expect(PROVIDER_CONTENT_TYPES[p].length).toBeGreaterThan(0);
    expect(PROVIDER_CONTENT_TYPES.suwayomi).toEqual(['manga', 'comic']);
  });
});

describe('restrictProviders', () => {
  it('keeps only the single chosen provider', () => {
    expect(restrictProviders(DEFAULT_SEARCH_PROVIDERS, 'mal')).toEqual({
      anilist: false,
      mal: true,
      mangadex: false,
      comicvine: false,
      openlibrary: false,
      audnex: false,
      novelupdates: false,
    });
  });

  it('keeps a chosen provider disabled when settings disable it', () => {
    const out = restrictProviders({ ...DEFAULT_SEARCH_PROVIDERS, mal: false }, 'mal');
    expect(Object.values(out).some(Boolean)).toBe(false);
  });

  it('accepts an array and keeps every listed key at its setting value', () => {
    const out = restrictProviders({ ...DEFAULT_SEARCH_PROVIDERS, mal: false }, [
      'anilist',
      'mal',
      'mangadex',
    ]);
    expect(out).toMatchObject({ anilist: true, mal: false, mangadex: true });
    expect(out.comicvine || out.openlibrary || out.audnex || out.novelupdates).toBe(false);
  });
});
