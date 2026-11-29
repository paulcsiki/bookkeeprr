import { afterEach, describe, expect, it, vi } from 'vitest';
import * as detect from '@/server/integrations/book-series/detect';
import { candidatesFromSelection } from '@/server/integrations/book-series/candidates';
import type { SeriesRow } from '@/server/db/schema';

afterEach(() => vi.restoreAllMocks());

/** Minimal SeriesRow stand-in; candidatesFromSelection only reads id + contentType. */
function row(id: number, title: string): SeriesRow {
  return { id, contentType: 'ebook', titleEnglish: title } as unknown as SeriesRow;
}

function detection(
  overrides: Partial<detect.DetectBookSeriesResult>,
): detect.DetectBookSeriesResult {
  return {
    name: 'Mistborn',
    source: 'googlebooks',
    externalId: 'gb-1',
    position: null,
    coverUrl: null,
    description: null,
    entries: [],
    ...overrides,
  };
}

describe('candidatesFromSelection', () => {
  it('tallies agreeing detections into one ranked candidate', async () => {
    vi.spyOn(detect, 'detectBookSeries')
      .mockResolvedValueOnce(detection({ position: 1 }))
      .mockResolvedValueOnce(detection({ position: 2 }))
      .mockResolvedValueOnce(detection({ name: 'Other Saga', externalId: 'gb-9' }));

    const out = await candidatesFromSelection([row(11, 'A'), row(12, 'B'), row(13, 'C')]);

    expect(out).toHaveLength(2);
    expect(out[0]!.externalId).toBe('gb-1');
    expect(out[0]!.matchedSeriesIds).toEqual([11, 12]);
    expect(out[1]!.matchedSeriesIds).toEqual([13]);
  });

  it('skips null detections and detections without an externalId', async () => {
    vi.spyOn(detect, 'detectBookSeries')
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(detection({ externalId: null }));

    const out = await candidatesFromSelection([row(1, 'A'), row(2, 'B')]);
    expect(out).toEqual([]);
  });

  it('keeps the richest entries list and falls back cover to the first entry cover', async () => {
    vi.spyOn(detect, 'detectBookSeries')
      .mockResolvedValueOnce(detection({ entries: [] }))
      .mockResolvedValueOnce(
        detection({
          entries: [
            {
              position: 1,
              title: 'The Final Empire',
              externalRef: 'gb-1',
              coverUrl: 'http://c/1.jpg',
            },
            { position: 2, title: 'The Well of Ascension', externalRef: 'gb-2', coverUrl: null },
          ],
        }),
      );

    const out = await candidatesFromSelection([row(1, 'A'), row(2, 'B')]);
    expect(out).toHaveLength(1);
    expect(out[0]!.entries).toHaveLength(2);
    expect(out[0]!.coverUrl).toBe('http://c/1.jpg');
    expect(out[0]!.totalBooks).toBe(2);
  });

  it('never rejects when a detection throws', async () => {
    vi.spyOn(detect, 'detectBookSeries')
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce(detection({}));

    const out = await candidatesFromSelection([row(1, 'A'), row(2, 'B')]);
    expect(out).toHaveLength(1);
    expect(out[0]!.matchedSeriesIds).toEqual([2]);
  });
});
