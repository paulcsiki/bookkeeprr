import {
  attentionCount,
  comicVineReady,
  defaultFolderHint,
  initialSlug,
  isValidSlug,
  providerErrorSummary,
  providerOptions,
  readySourcesFor,
  rowFailure,
  rowProvider,
  sourceRows,
} from '@/features/discover/model';
import { buildAddBody } from '@/api/add-body';
import { addErrorMessage } from '@/features/discover/useDiscoverAdd';
import { ApiError } from '@/api/client';
import type { DiscoverSource } from '@/api/hooks/useDiscoverSources';

const SOURCES: DiscoverSource[] = [
  { id: 'anilist', label: 'AniList', configured: true, enabled: true },
  { id: 'mal', label: 'MyAnimeList', configured: false, enabled: true },
  { id: 'mangadex', label: 'MangaDex', configured: true, enabled: false },
  { id: 'comicvine', label: 'ComicVine', configured: false, enabled: true },
  { id: 'novelupdates', label: 'NovelUpdates', configured: false, enabled: true },
  {
    id: 'openlibrary',
    label: 'OpenLibrary',
    configured: true,
    enabled: true,
    contentTypes: ['ebook'],
  },
];

describe('rowProvider / rowFailure', () => {
  it('maps rows to providers, manga trending by its meta line', () => {
    expect(rowProvider({ id: 'trending', meta: 'AniList · trending' })).toBe('anilist');
    expect(rowProvider({ id: 'trending', meta: 'MyAnimeList · popularity' })).toBe('mal');
    expect(rowProvider({ id: 'comic-recent', meta: 'ComicVine' })).toBe('comicvine');
    expect(rowProvider({ id: 'mystery', meta: '' })).toBeNull();
  });

  it('reports a failure only for an empty row whose provider errored', () => {
    const errors = [
      { provider: 'anilist', contentType: 'manga', message: '429 Too Many Requests' },
    ];
    expect(rowFailure({ id: 'popular', meta: '', items: [] }, errors)?.message).toBe(
      '429 Too Many Requests',
    );
    expect(rowFailure({ id: 'popular', meta: '', items: [{} as never] }, errors)).toBeNull();
    expect(rowFailure({ id: 'ebook-trending', meta: '', items: [] }, errors)).toBeNull();
  });
});

describe('sourceRows', () => {
  const errors = [
    { provider: 'anilist', contentType: 'manga', message: 'timed out' },
    { provider: 'googlebooks', contentType: 'ebook', message: '429' },
  ];
  const rows = sourceRows(SOURCES, errors);
  const byId = Object.fromEntries(rows.map((r) => [r.id, r]));

  it('derives ready / no-key / disabled / error with notes and fix routes', () => {
    expect(byId.anilist).toMatchObject({ state: 'error', note: 'timed out', fix: null });
    expect(byId.mal).toMatchObject({ state: 'no-key', fix: { provider: 'mal' } });
    expect(byId.mangadex).toMatchObject({ state: 'disabled', fix: { provider: 'mangadex' } });
    expect(byId.comicvine).toMatchObject({ state: 'no-key', fix: { provider: 'comicvine' } });
    expect(byId.novelupdates).toMatchObject({
      note: 'Needs FlareSolverr',
      fix: { provider: 'novelupdates' },
    });
    expect(byId.openlibrary).toMatchObject({ state: 'ready', note: 'eBooks' });
  });

  it('adds rows for failed providers that are not listed sources', () => {
    expect(byId.googlebooks).toMatchObject({
      name: 'Google Books',
      state: 'error',
      types: ['ebook'],
      fix: { provider: 'googlebooks' },
    });
  });

  it('counts attention (no key + down, not off) and ready sources per type', () => {
    expect(attentionCount(rows)).toBe(5);
    expect(readySourcesFor(rows, 'ebook').map((r) => r.id)).toEqual(['openlibrary']);
  });

  it('offers every provider of a type with a reason when it cannot be picked', () => {
    expect(providerOptions(rows, 'manga')).toEqual([
      { id: 'anilist', name: 'AniList', reason: 'down' },
      { id: 'mal', name: 'MyAnimeList', reason: 'needs key' },
      { id: 'mangadex', name: 'MangaDex', reason: 'off' },
    ]);
  });

  it('treats unknown ComicVine status as ready', () => {
    expect(comicVineReady(undefined)).toBe(true);
    expect(comicVineReady(SOURCES)).toBe(false);
  });
});

describe('add options', () => {
  it('validates NovelUpdates slugs and only prefills a given one', () => {
    expect(isValidSlug('')).toBe(true);
    expect(isValidSlug('re-zero')).toBe(true);
    expect(isValidSlug('Re Zero')).toBe(false);
    expect(initialSlug('nu:spice-and-wolf')).toBe('spice-and-wolf');
    expect(initialSlug('12345')).toBe('');
    expect(initialSlug('12345', { novelupdates: 'mushoku' })).toBe('mushoku');
  });

  it('hints the server default folder per type', () => {
    expect(defaultFolderHint('manga', 'Berserk')).toBe('comics/Berserk');
    expect(defaultFolderHint('novel', 'A/B')).toBe('books/A B');
  });

  it('builds a body with folder, monitoring, tracking, group and slug', () => {
    const manga = buildAddBody({ contentType: 'manga', sourceId: '42', title: 'Berserk' }, 3, 9, {
      rootPath: ' /media/x ',
      monitoring: 'all',
      granularity: 'chapter',
    });
    expect(manga).toMatchObject({
      anilistId: 42,
      rootPath: '/media/x',
      monitoring: 'all',
      granularity: 'chapter',
      groupId: 9,
      qualityProfileId: 3,
    });
    const novel = buildAddBody({ contentType: 'novel', sourceId: '7', title: 'Spice' }, 1, null, {
      novelUpdatesSlug: 'spice-and-wolf',
      rootPath: '',
    });
    expect(novel).toMatchObject({ anilistId: 7, novelUpdatesSlug: 'spice-and-wolf' });
    expect(novel).not.toHaveProperty('rootPath');
    expect(novel).not.toHaveProperty('groupId');
    const ebook = buildAddBody({ contentType: 'ebook', sourceId: 'OL1W', title: 'Dune' }, 1, null, {
      rootPath: '/ignored',
    });
    expect(ebook).not.toHaveProperty('rootPath');
    // No choice for a single book: the server resolves `auto` (to All).
    expect(ebook).toMatchObject({ monitoring: 'auto' });
  });

  it('turns server errors into readable add failures', () => {
    expect(
      addErrorMessage(
        new ApiError(
          422,
          { error: 'invalid foreign key (likely qualityProfileId)', detail: 'FOREIGN KEY' },
          'x',
        ),
      ),
    ).toBe('That quality profile no longer exists. Pick another in Add options.');
    expect(addErrorMessage(new ApiError(422, { error: 'invalid groupId' }, 'x'))).toBe(
      'That group was deleted. Pick another in Add options.',
    );
    // `{ message }` envelopes (e.g. a 403) read their message.
    expect(addErrorMessage(new ApiError(403, { message: 'Admins only' }, 'x'))).toBe('Admins only');
    expect(addErrorMessage(new ApiError(400, { error: 'title is required' }, 'x'))).toBe(
      'title is required',
    );
    expect(addErrorMessage(new ApiError(0, null, 'x'))).toBe("Couldn't reach the server.");
    expect(addErrorMessage(new Error('boom'))).toBe('Please try again.');
  });

  it('summarises failed providers by name', () => {
    expect(
      providerErrorSummary([
        { provider: 'anilist', contentType: null, message: '' },
        { provider: 'itunes', contentType: null, message: '' },
      ]),
    ).toBe("AniList and Apple Books didn't answer");
  });
});
