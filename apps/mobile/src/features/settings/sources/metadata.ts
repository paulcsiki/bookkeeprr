// The metadata sources page: which sources exist, what each needs and the
// status badge it shows. Pure so it can be unit tested.

import type { BadgeTone } from '@/components/kit';
import type { ContentType, SearchProviders } from '@/api/schemas';

export type MetaId =
  | 'anilist'
  | 'mal'
  | 'mangadex'
  | 'comicvine'
  | 'openlibrary'
  | 'googlebooks'
  | 'audnex'
  | 'nyt'
  | 'novelupdates';

/** The sources that keep a secret on the server. */
export type SecretId = 'mal' | 'comicvine' | 'googlebooks' | 'nyt';

export interface MetaSource {
  id: MetaId;
  initials: string;
  name: string;
  types: ContentType[];
  help: string;
  /** The server's on/off flag, when it has one. */
  toggle?: keyof SearchProviders;
  /** Fails the source until it is set. */
  required?: 'secret' | 'flare';
  /** Where the key goes and how to get one. */
  secret?: { label: string; how: string };
  /** Shows "Configure" even without a key (NovelUpdates needs FlareSolverr). */
  flare?: boolean;
}

export const META_SOURCES: readonly MetaSource[] = [
  {
    id: 'anilist',
    initials: 'AL',
    name: 'AniList',
    types: ['manga', 'novel'],
    help: 'Manga and light novels. No key needed.',
    toggle: 'anilist',
  },
  {
    id: 'mal',
    initials: 'MA',
    name: 'MyAnimeList',
    types: ['manga'],
    help: 'Cross-links, MAL-only titles and the Discover popularity ranking.',
    toggle: 'mal',
    required: 'secret',
    secret: {
      label: 'Client ID',
      how: 'Create one at myanimelist.net/apiconfig. Any redirect URL, like http://localhost, works.',
    },
  },
  {
    id: 'mangadex',
    initials: 'MD',
    name: 'MangaDex',
    types: ['manga'],
    help: 'Manga title completion and cross-linking. No key needed.',
    toggle: 'mangadex',
  },
  {
    id: 'comicvine',
    initials: 'CV',
    name: 'ComicVine',
    types: ['comic'],
    help: 'Comic series, issues and covers. Skipped until a key is set.',
    toggle: 'comicvine',
    required: 'secret',
    secret: { label: 'API key', how: 'Free key at comicvine.gamespot.com/api.' },
  },
  {
    id: 'openlibrary',
    initials: 'OL',
    name: 'OpenLibrary',
    types: ['ebook'],
    help: 'Ebooks. No key needed.',
    toggle: 'openlibrary',
  },
  {
    id: 'googlebooks',
    initials: 'GB',
    name: 'Google Books',
    types: ['novel', 'ebook'],
    help: 'Volume counts, covers and descriptions. Works without a key at a low daily quota.',
    secret: {
      label: 'API key',
      how: 'Create a key in the Google Cloud console and enable the Books API.',
    },
  },
  {
    id: 'audnex',
    initials: 'AX',
    name: 'Audnex',
    types: ['audio'],
    help: 'Audiobooks. No key needed.',
    toggle: 'audnex',
  },
  {
    id: 'nyt',
    initials: 'NY',
    name: 'NYT Books',
    types: ['audio'],
    help: 'Audiobook bestseller lists for Discover.',
    secret: { label: 'API key', how: 'Enable the Books API at developer.nytimes.com.' },
  },
  {
    id: 'novelupdates',
    initials: 'NU',
    name: 'NovelUpdates',
    types: ['novel'],
    help: 'Web and Korean novels. Needs FlareSolverr.',
    toggle: 'novelupdates',
    required: 'flare',
    flare: true,
  },
];

export const metaSource = (id: MetaId): MetaSource =>
  META_SOURCES.find((s) => s.id === id) as MetaSource;

/** True when the row has something to configure (a key or the FlareSolverr URL). */
export const isConfigurable = (s: MetaSource): boolean => s.secret !== undefined || !!s.flare;

export interface MetaContext {
  /** The switches as they are on screen. */
  on: SearchProviders;
  /** Which secrets the server has stored. */
  stored: Record<SecretId, boolean>;
  /** Whether a FlareSolverr URL is saved. */
  flareSet: boolean;
}

/** The status badge of a source row: tone and label. */
export function metaStatus(s: MetaSource, ctx: MetaContext): { tone: BadgeTone; label: string } {
  if (s.toggle && !ctx.on[s.toggle]) return { tone: 'neutral', label: 'Off' };
  if (s.required === 'flare' && !ctx.flareSet) return { tone: 'warn', label: 'Needs FlareSolverr' };
  if (s.required === 'secret' && !ctx.stored[s.id as SecretId]) {
    return { tone: 'warn', label: s.id === 'mal' ? 'Needs client ID' : 'Needs key' };
  }
  // Keyed extras (Google Books, NYT) work without one or are simply unused.
  if (s.secret && s.required === undefined && !ctx.stored[s.id as SecretId]) {
    return { tone: 'neutral', label: 'No key' };
  }
  return { tone: 'ok', label: 'Ready' };
}

export const attentionCount = (ctx: MetaContext): number =>
  META_SOURCES.filter((s) => metaStatus(s, ctx).tone === 'warn').length;
