import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/server/integrations/suwayomi', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  fetchSourceManga: vi.fn(),
}));

import { fetchSourceManga, SuwayomiError } from '@/server/integrations/suwayomi';
import type { SuwayomiSourceManga } from '@/server/integrations/suwayomi';
import {
  SUWAYOMI_SOURCE_TIMEOUT_MS,
  searchSuwayomi,
  toDiscoverResult,
} from '@/server/discover/suwayomi';

const mock = vi.mocked(fetchSourceManga);
const conn = { baseUrl: 'http://s', authMode: 'none' as const, username: '', password: '' };

const manga = (id: number, over: Partial<SuwayomiSourceManga> = {}): SuwayomiSourceManga => ({
  mangaId: id,
  title: `M${id}`,
  url: `/m/${id}`,
  realUrl: null,
  thumbnailUrl: `/api/v1/manga/${id}/thumbnail`,
  author: 'A',
  artist: null,
  description: 'D',
  genres: ['Action'],
  status: 'ONGOING',
  ...over,
});
const src = (id: string) => ({ id, displayName: `Src ${id}`, lang: 'en' });

beforeEach(() => mock.mockReset());
afterEach(() => vi.useRealTimers());

describe('toDiscoverResult', () => {
  it('keeps null author/description/thumbnail as null', () => {
    const r = toDiscoverResult(
      manga(7, { author: null, description: null, thumbnailUrl: null }),
      src('1'),
    );
    expect(r.author).toBeNull();
    expect(r.description).toBeNull();
    expect(r.coverUrl).toBeNull();
    expect(r.contentType).toBe('manga');
    expect(r.source).toBe('suwayomi');
    expect(r.inLib).toBe(false);
    expect(r.detail).toBe('Src 1 · EN');
  });

  it("sourceId '1987105317893699901' appears unchanged in result.suwayomi.sourceId and result.sourceId", () => {
    const big = '1987105317893699901';
    const r = toDiscoverResult(manga(5), src(big));
    expect(r.suwayomi?.sourceId).toBe(big);
    expect(r.sourceId).toBe(`suwayomi:${big}:5`);
  });
});

describe('searchSuwayomi without sourceId', () => {
  const base = { conn, q: 'x', page: 1 };

  it('returns other sources when one rejects', async () => {
    mock.mockImplementation(async (_c, id) => {
      if (id === 'A') throw new SuwayomiError('boom', 'graphql');
      return { hasNextPage: false, mangas: [manga(1), manga(2)] };
    });
    const out = await searchSuwayomi({
      ...base,
      preferred: [
        { id: 'A', name: 'A' },
        { id: 'B', name: 'B' },
      ],
      sources: [src('A'), src('B')],
    });
    expect(out.results).toHaveLength(2);
    expect(out.errors['suwayomi:A']).toBe('boom');
    expect(out.hasNextPage).toBeUndefined();
  });

  it('keeps preferred order and skips uninstalled sources', async () => {
    mock.mockImplementation(async (_c, id) => ({
      hasNextPage: false,
      mangas: [manga(id === 'B' ? 10 : 20)],
    }));
    const out = await searchSuwayomi({
      ...base,
      preferred: [
        { id: 'B', name: 'B' },
        { id: 'gone', name: 'gone' },
        { id: 'A', name: 'A' },
      ],
      sources: [src('A'), src('B')],
    });
    expect(out.results.map((r) => r.suwayomi?.sourceId)).toEqual(['B', 'A']);
    expect(out.errors).toEqual({});
  });

  it('caps concurrency at 3', async () => {
    let inFlight = 0;
    let max = 0;
    mock.mockImplementation(async () => {
      inFlight++;
      max = Math.max(max, inFlight);
      await new Promise((r) => setTimeout(r, 10));
      inFlight--;
      return { hasNextPage: false, mangas: [] };
    });
    const ids = ['1', '2', '3', '4', '5'];
    await searchSuwayomi({
      ...base,
      preferred: ids.map((id) => ({ id, name: id })),
      sources: ids.map(src),
    });
    expect(mock).toHaveBeenCalledTimes(5);
    expect(max).toBe(3);
  });

  it('times out a hanging source', async () => {
    vi.useFakeTimers();
    mock.mockImplementation(async (_c, id) =>
      id === 'A' ? new Promise(() => {}) : { hasNextPage: false, mangas: [manga(1)] },
    );
    const p = searchSuwayomi({
      ...base,
      preferred: [
        { id: 'A', name: 'A' },
        { id: 'B', name: 'B' },
      ],
      sources: [src('A'), src('B')],
    });
    await vi.advanceTimersByTimeAsync(SUWAYOMI_SOURCE_TIMEOUT_MS + 1);
    const out = await p;
    expect(out.results).toHaveLength(1);
    expect(out.errors['suwayomi:A']).toMatch(/timed out/);
  });
});

describe('searchSuwayomi with sourceId', () => {
  it('fetches the requested page of that source and returns hasNextPage', async () => {
    mock.mockResolvedValue({ hasNextPage: true, mangas: [manga(1)] });
    const out = await searchSuwayomi({
      conn,
      q: 'x',
      page: 3,
      sourceId: 'A',
      preferred: [{ id: 'B', name: 'B' }],
      sources: [src('A'), src('B')],
    });
    expect(mock).toHaveBeenCalledTimes(1);
    expect(mock).toHaveBeenCalledWith(conn, 'A', 'SEARCH', 3, 'x');
    expect(out.hasNextPage).toBe(true);
    expect(out.results).toHaveLength(1);
  });
});
