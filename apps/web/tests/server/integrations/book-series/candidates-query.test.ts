import { afterEach, describe, expect, it, vi } from 'vitest';
import * as gb from '@/server/integrations/googlebooks';
import * as ol from '@/server/integrations/openlibrary';
import * as itunes from '@/server/integrations/itunes/client';
import { googleBooksApiKeySetting } from '@/server/db/settings/googlebooks';
import {
  ProvidersUnavailableError,
  candidatesFromQuery,
} from '@/server/integrations/book-series/candidates';

afterEach(() => vi.restoreAllMocks());

function mockGoogleBooks(derived: ReturnType<typeof gb.deriveSeriesFromEditions>): void {
  vi.spyOn(googleBooksApiKeySetting, 'get').mockResolvedValue('');
  vi.spyOn(gb, 'searchSeriesVolumes').mockResolvedValue([]);
  vi.spyOn(gb, 'deriveSeriesFromEditions').mockReturnValue(derived);
}

describe('candidatesFromQuery - ebook', () => {
  it('builds a googlebooks candidate from derived volumes', async () => {
    mockGoogleBooks({
      totalVolumes: 3,
      publisher: null,
      seriesCoverUrl: 'http://c/series.jpg',
      seriesDescription: 'An epic.',
      volumes: [
        {
          number: 1,
          title: 'The Final Empire',
          coverUrl: 'http://c/1.jpg',
          description: null,
          pageCount: null,
          googleBooksVolumeId: 'gb-1',
          isbn: '9780765311788',
        },
        {
          number: 2,
          title: 'The Well of Ascension',
          coverUrl: null,
          description: null,
          pageCount: null,
          googleBooksVolumeId: 'gb-2',
          isbn: null,
        },
      ],
    });
    vi.spyOn(ol, 'searchBooks').mockResolvedValue([]);

    const out = await candidatesFromQuery('ebook', 'Mistborn');

    const gbCand = out.find((c) => c.source === 'googlebooks');
    expect(gbCand).toBeDefined();
    expect(gbCand!.externalId).toBe('gb-1');
    expect(gbCand!.name).toBe('Mistborn');
    expect(gbCand!.coverUrl).toBe('http://c/series.jpg');
    expect(gbCand!.description).toBe('An epic.');
    expect(gbCand!.totalBooks).toBe(3);
    expect(gbCand!.entries).toEqual([
      { position: 1, title: 'The Final Empire', externalRef: 'gb-1', coverUrl: 'http://c/1.jpg' },
      { position: 2, title: 'The Well of Ascension', externalRef: 'gb-2', coverUrl: null },
    ]);
    expect(gbCand!.matchedSeriesIds).toEqual([]);
  });

  it('builds openlibrary candidates by walking top hits to their series', async () => {
    mockGoogleBooks(null);
    vi.spyOn(ol, 'searchBooks').mockResolvedValue([
      {
        olid: 'OL1W',
        title: 'Northern Lights',
        author: null,
        firstPublishYear: 1995,
        isbn: null,
        coverUrl: 'http://c/nl.jpg',
      },
    ]);
    vi.spyOn(ol, 'getWork').mockResolvedValue({
      series: [{ series: { key: '/series/OL9S' }, position: '1' }],
      alternateTitles: [],
    } as never);
    vi.spyOn(ol, 'getOLSeries').mockResolvedValue({ name: 'His Dark Materials' });
    vi.spyOn(ol, 'getOLSeriesWorks').mockResolvedValue([
      {
        workKey: '/works/OL1W',
        title: 'Northern Lights',
        coverUrl: 'http://c/nl.jpg',
        firstPublishYear: 1995,
      },
      { workKey: '/works/OL2W', title: 'The Subtle Knife', coverUrl: null, firstPublishYear: 1997 },
    ]);

    const out = await candidatesFromQuery('ebook', 'His Dark Materials');

    expect(out).toHaveLength(1);
    expect(out[0]!.source).toBe('openlibrary');
    expect(out[0]!.externalId).toBe('/series/OL9S');
    expect(out[0]!.name).toBe('His Dark Materials');
    expect(out[0]!.entries).toEqual([
      {
        position: 1,
        title: 'Northern Lights',
        externalRef: '/works/OL1W',
        coverUrl: 'http://c/nl.jpg',
      },
      { position: 2, title: 'The Subtle Knife', externalRef: '/works/OL2W', coverUrl: null },
    ]);
  });

  it('rejects with ProvidersUnavailableError when every provider fails', async () => {
    vi.spyOn(googleBooksApiKeySetting, 'get').mockResolvedValue('');
    vi.spyOn(gb, 'searchSeriesVolumes').mockRejectedValue(new Error('429'));
    vi.spyOn(ol, 'searchBooks').mockRejectedValue(new Error('down'));

    await expect(candidatesFromQuery('ebook', 'anything')).rejects.toBeInstanceOf(
      ProvidersUnavailableError,
    );
  });

  it('returns [] when one provider fails and the other answers with nothing', async () => {
    vi.spyOn(googleBooksApiKeySetting, 'get').mockResolvedValue('');
    vi.spyOn(gb, 'searchSeriesVolumes').mockRejectedValue(new Error('429'));
    vi.spyOn(ol, 'searchBooks').mockResolvedValue([]);

    await expect(candidatesFromQuery('ebook', 'anything')).resolves.toEqual([]);
  });

  it('audiobook: rejects when iTunes fails, [] when it answers with nothing', async () => {
    vi.spyOn(itunes, 'searchAudiobooks').mockRejectedValueOnce(new Error('down'));
    await expect(candidatesFromQuery('audiobook', 'x')).rejects.toBeInstanceOf(
      ProvidersUnavailableError,
    );
    vi.spyOn(itunes, 'searchAudiobooks').mockResolvedValueOnce([]);
    await expect(candidatesFromQuery('audiobook', 'x')).resolves.toEqual([]);
  });

  it('isolates a per-hit failure: one bad hit does not sink the other', async () => {
    mockGoogleBooks(null);
    vi.spyOn(ol, 'searchBooks').mockResolvedValue([
      {
        olid: 'OL1W',
        title: 'Bad Hit',
        author: null,
        firstPublishYear: null,
        isbn: null,
        coverUrl: null,
      },
      {
        olid: 'OL2W',
        title: 'Northern Lights',
        author: null,
        firstPublishYear: 1995,
        isbn: null,
        coverUrl: 'http://c/nl.jpg',
      },
    ]);
    // Argument-keyed rather than call-order-keyed (Once-chaining), so the
    // assertion holds regardless of the exact scheduling of the parallel map.
    vi.spyOn(ol, 'getWork').mockImplementation((olid: string) => {
      if (olid === 'OL1W') return Promise.reject(new Error('OL down for this hit'));
      return Promise.resolve({
        series: [{ series: { key: '/series/OL9S' }, position: '1' }],
        alternateTitles: [],
      } as never);
    });
    vi.spyOn(ol, 'getOLSeries').mockResolvedValue({ name: 'His Dark Materials' });
    vi.spyOn(ol, 'getOLSeriesWorks').mockResolvedValue([
      {
        workKey: '/works/OL2W',
        title: 'Northern Lights',
        coverUrl: 'http://c/nl.jpg',
        firstPublishYear: 1995,
      },
    ]);

    const out = await candidatesFromQuery('ebook', 'His Dark Materials');

    expect(out).toHaveLength(1);
    expect(out[0]!.source).toBe('openlibrary');
    expect(out[0]!.externalId).toBe('/series/OL9S');
  });

  it('caps the OL walk at the top 3 hits', async () => {
    mockGoogleBooks(null);
    vi.spyOn(ol, 'searchBooks').mockResolvedValue([
      {
        olid: 'OL1W',
        title: 'Hit 1',
        author: null,
        firstPublishYear: null,
        isbn: null,
        coverUrl: null,
      },
      {
        olid: 'OL2W',
        title: 'Hit 2',
        author: null,
        firstPublishYear: null,
        isbn: null,
        coverUrl: null,
      },
      {
        olid: 'OL3W',
        title: 'Hit 3',
        author: null,
        firstPublishYear: null,
        isbn: null,
        coverUrl: null,
      },
      {
        olid: 'OL4W',
        title: 'Hit 4',
        author: null,
        firstPublishYear: null,
        isbn: null,
        coverUrl: null,
      },
    ]);
    const getWorkSpy = vi.spyOn(ol, 'getWork').mockResolvedValue(null);

    await candidatesFromQuery('ebook', 'anything');

    expect(getWorkSpy.mock.calls.length).toBe(3);
  });

  it('dedups two hits that resolve to the same series', async () => {
    mockGoogleBooks(null);
    vi.spyOn(ol, 'searchBooks').mockResolvedValue([
      {
        olid: 'OL1W',
        title: 'Northern Lights',
        author: null,
        firstPublishYear: 1995,
        isbn: null,
        coverUrl: 'http://c/nl.jpg',
      },
      {
        olid: 'OL2W',
        title: 'The Subtle Knife',
        author: null,
        firstPublishYear: 1997,
        isbn: null,
        coverUrl: 'http://c/sk.jpg',
      },
    ]);
    vi.spyOn(ol, 'getWork').mockResolvedValue({
      series: [{ series: { key: '/series/OL9S' }, position: '1' }],
      alternateTitles: [],
    } as never);
    vi.spyOn(ol, 'getOLSeries').mockResolvedValue({ name: 'His Dark Materials' });
    vi.spyOn(ol, 'getOLSeriesWorks').mockResolvedValue([
      {
        workKey: '/works/OL1W',
        title: 'Northern Lights',
        coverUrl: 'http://c/nl.jpg',
        firstPublishYear: 1995,
      },
      { workKey: '/works/OL2W', title: 'The Subtle Knife', coverUrl: null, firstPublishYear: 1997 },
    ]);

    const out = await candidatesFromQuery('ebook', 'His Dark Materials');

    expect(out).toHaveLength(1);
    expect(out[0]!.externalId).toBe('/series/OL9S');
  });

  it('falls back to the hit cover when every series-work cover is null', async () => {
    mockGoogleBooks(null);
    vi.spyOn(ol, 'searchBooks').mockResolvedValue([
      {
        olid: 'OL1W',
        title: 'Northern Lights',
        author: null,
        firstPublishYear: 1995,
        isbn: null,
        coverUrl: 'http://c/hit.jpg',
      },
    ]);
    vi.spyOn(ol, 'getWork').mockResolvedValue({
      series: [{ series: { key: '/series/OL9S' }, position: '1' }],
      alternateTitles: [],
    } as never);
    vi.spyOn(ol, 'getOLSeries').mockResolvedValue({ name: 'His Dark Materials' });
    vi.spyOn(ol, 'getOLSeriesWorks').mockResolvedValue([
      { workKey: '/works/OL1W', title: 'Northern Lights', coverUrl: null, firstPublishYear: 1995 },
      { workKey: '/works/OL2W', title: 'The Subtle Knife', coverUrl: null, firstPublishYear: 1997 },
    ]);

    const out = await candidatesFromQuery('ebook', 'His Dark Materials');

    expect(out).toHaveLength(1);
    expect(out[0]!.coverUrl).toBe('http://c/hit.jpg');
  });
});

describe('candidatesFromQuery - audiobook', () => {
  it('groups iTunes hits by collectionId', async () => {
    vi.spyOn(itunes, 'searchAudiobooks').mockResolvedValue([
      {
        id: 't1',
        title: 'The Kingkiller Chronicle',
        author: 'Patrick Rothfuss',
        releaseYear: 2007,
        coverUrl: 'http://c/kk.jpg',
        collectionId: 55,
        collectionName: 'The Kingkiller Chronicle',
        trackName: 'The Name of the Wind',
        description: null,
      },
      {
        id: 't2',
        title: 'The Kingkiller Chronicle',
        author: 'Patrick Rothfuss',
        releaseYear: 2011,
        coverUrl: null,
        collectionId: 55,
        collectionName: 'The Kingkiller Chronicle',
        trackName: "The Wise Man's Fear",
        description: null,
      },
      {
        id: 't3',
        title: 'Standalone',
        author: null,
        releaseYear: null,
        coverUrl: null,
        collectionId: null,
        collectionName: null,
        trackName: null,
        description: null,
      },
    ]);

    const out = await candidatesFromQuery('audiobook', 'kingkiller');

    expect(out).toHaveLength(1);
    expect(out[0]!.source).toBe('itunes');
    expect(out[0]!.externalId).toBe('55');
    expect(out[0]!.contentType).toBe('audiobook');
    expect(out[0]!.entries.map((e) => e.title)).toEqual([
      'The Name of the Wind',
      "The Wise Man's Fear",
    ]);
  });
});
