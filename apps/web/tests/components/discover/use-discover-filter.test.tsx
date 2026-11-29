/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ContentType } from '@bookkeeprr/types';
import { useDiscoverFilter } from '@/components/discover/useDiscoverFilter';
import type { DiscoverSource, DiscoverSourcesResponse } from '@/components/discover/api';

const mockFetch = vi.fn();

function meta(
  id: DiscoverSource['id'],
  label: string,
  contentTypes: ContentType[],
  enabled = true,
) {
  return { id, label, configured: true, enabled, contentTypes };
}

const BASE = [
  meta('anilist', 'AniList', ['manga', 'light_novel']),
  meta('mangadex', 'MangaDex', ['manga']),
  meta('comicvine', 'ComicVine', ['comic']),
];

const SUWAYOMI = {
  sources: [
    {
      id: '1',
      displayName: 'Alpha',
      lang: 'en',
      isNsfw: false,
      supportsLatest: true,
      preferredRank: null,
    },
  ],
};

function respond(body: unknown): void {
  mockFetch.mockResolvedValue({ ok: true, status: 200, json: async () => body });
}

function run(contentType: ContentType | 'all') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return renderHook(({ ct }) => useDiscoverFilter(ct, 'test.discover'), {
    wrapper,
    initialProps: { ct: contentType },
  });
}

describe('useDiscoverFilter', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.stubGlobal('fetch', mockFetch);
    mockFetch.mockReset();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('resets a stored suwayomi provider to all when the response has no suwayomi', async () => {
    window.localStorage.setItem('test.discover.provider', 'suwayomi');
    respond({ sources: BASE } satisfies DiscoverSourcesResponse);
    const { result } = run('manga');
    await waitFor(() => expect(result.current.options.providers.length).toBe(3));
    expect(result.current.provider).toBe('all');
  });

  it('keeps a stored suwayomi provider when offered and appends it last', async () => {
    window.localStorage.setItem('test.discover.provider', 'suwayomi');
    respond({ sources: BASE, suwayomi: SUWAYOMI });
    const { result } = run('manga');
    await waitFor(() => expect(result.current.options.providers.length).toBe(4));
    expect(result.current.provider).toBe('suwayomi');
    expect(result.current.options.providers.at(-1)).toMatchObject({
      id: 'suwayomi',
      label: 'Suwayomi',
    });
  });

  it('drops a stored source that is not in the list', async () => {
    window.localStorage.setItem('test.discover.suwayomiSource', '999');
    respond({ sources: BASE, suwayomi: SUWAYOMI });
    const { result } = run('manga');
    await waitFor(() => expect(result.current.options.suwayomiSources.length).toBe(1));
    expect(result.current.sourceId).toBeNull();
  });

  it('keeps a stored source that is in the list', async () => {
    window.localStorage.setItem('test.discover.suwayomiSource', '1');
    respond({ sources: BASE, suwayomi: SUWAYOMI });
    const { result } = run('manga');
    await waitFor(() => expect(result.current.options.suwayomiSources.length).toBe(1));
    expect(result.current.sourceId).toBe('1');
  });

  it('does not drop a stored source when Suwayomi reported an error', async () => {
    window.localStorage.setItem('test.discover.suwayomiSource', '1');
    respond({ sources: BASE, suwayomi: { sources: [], error: 'down' } });
    const { result } = run('manga');
    await waitFor(() => expect(result.current.options.suwayomiError).toBe('down'));
    expect(result.current.sourceId).toBe('1');
  });

  it('resets to all when the content type no longer fits the provider', async () => {
    window.localStorage.setItem('test.discover.provider', 'comicvine');
    respond({ sources: BASE });
    const { result, rerender } = run('comic');
    await waitFor(() => expect(result.current.options.providers.length).toBe(3));
    expect(result.current.provider).toBe('comicvine');
    rerender({ ct: 'ebook' });
    expect(result.current.provider).toBe('all');
  });

  it('resets a stored provider that is disabled', async () => {
    window.localStorage.setItem('test.discover.provider', 'mangadex');
    respond({ sources: [meta('mangadex', 'MangaDex', ['manga'], false)] });
    const { result } = run('manga');
    await waitFor(() => expect(result.current.options.providers.length).toBe(1));
    expect(result.current.provider).toBe('all');
  });

  it('persists choices under the prefix', async () => {
    respond({ sources: BASE, suwayomi: SUWAYOMI });
    const { result } = run('manga');
    await waitFor(() => expect(result.current.options.providers.length).toBe(4));
    act(() => result.current.setProvider('suwayomi'));
    act(() => result.current.setSourceId('1'));
    expect(window.localStorage.getItem('test.discover.provider')).toBe('suwayomi');
    expect(window.localStorage.getItem('test.discover.suwayomiSource')).toBe('1');
    expect(result.current.provider).toBe('suwayomi');
    act(() => result.current.setSourceId(null));
    expect(window.localStorage.getItem('test.discover.suwayomiSource')).toBeNull();
  });

  it('works with defaults when localStorage throws', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    respond({ sources: BASE, suwayomi: SUWAYOMI });
    const { result } = run('manga');
    await waitFor(() => expect(result.current.options.providers.length).toBe(4));
    expect(result.current.provider).toBe('all');
    expect(result.current.sourceId).toBeNull();
    act(() => result.current.setProvider('anilist'));
    expect(result.current.provider).toBe('anilist');
  });

  it('is not hydrated on the first render and is once stored values are read', async () => {
    window.localStorage.setItem('test.discover.provider', 'anilist');
    respond({ sources: BASE });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const seen: boolean[] = [];
    const { result } = renderHook(
      () => {
        const f = useDiscoverFilter('manga', 'test.discover');
        seen.push(f.hydrated);
        return f;
      },
      {
        wrapper: ({ children }: { children: React.ReactNode }) => (
          <QueryClientProvider client={qc}>{children}</QueryClientProvider>
        ),
      },
    );
    expect(seen[0]).toBe(false);
    await waitFor(() => expect(result.current.hydrated).toBe(true));
    expect(result.current.provider).toBe('anilist');
  });
});
