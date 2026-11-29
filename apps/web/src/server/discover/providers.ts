// Client-safe: type-only imports, no db / node / server-only modules. A client
// component imports this to decide which providers to offer per content type.
import type { ContentType } from '@/server/content-type';
import type { SearchProviders } from '@/server/db/settings/search-providers';

export const METADATA_PROVIDERS = [
  'anilist',
  'mal',
  'mangadex',
  'comicvine',
  'openlibrary',
  'audnex',
  'novelupdates',
] as const;

export type MetadataProvider = (typeof METADATA_PROVIDERS)[number];
export type DiscoverProvider = MetadataProvider | 'suwayomi';

export const PROVIDER_CONTENT_TYPES: Record<DiscoverProvider, ContentType[]> = {
  anilist: ['manga', 'light_novel'],
  mal: ['manga'],
  mangadex: ['manga'],
  comicvine: ['comic'],
  openlibrary: ['ebook'],
  audnex: ['audiobook'],
  novelupdates: ['light_novel'],
  suwayomi: ['manga', 'comic'],
};

export function providerServes(p: DiscoverProvider, ct: ContentType | 'all'): boolean {
  return ct === 'all' || PROVIDER_CONTENT_TYPES[p].includes(ct);
}

/** Every listed provider keeps its setting value; all other providers are off. */
export function restrictProviders(
  settings: SearchProviders,
  only: MetadataProvider | MetadataProvider[],
): SearchProviders {
  const keep = new Set<MetadataProvider>(Array.isArray(only) ? only : [only]);
  const out = { ...settings };
  for (const key of METADATA_PROVIDERS) out[key] = keep.has(key) ? settings[key] : false;
  return out;
}

/** Sources a discover detail lookup accepts (`fixture` is a test-only source). */
export const DISCOVER_DETAIL_SOURCES = [
  'anilist',
  'mal',
  'mangadex',
  'comicvine',
  'openlibrary',
  'audnex',
  'nyt',
  'librivox',
  'googlebooks',
  'itunes',
  'fixture',
] as const;
