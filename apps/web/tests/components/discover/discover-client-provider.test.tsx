/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DiscoverClient } from '@/app/(app)/discover/DiscoverClient';

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
}));

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const SOURCES_BODY = {
  sources: [
    {
      id: 'anilist',
      label: 'AniList',
      configured: true,
      enabled: true,
      contentTypes: ['manga', 'light_novel'],
    },
    { id: 'mal', label: 'MyAnimeList', configured: true, enabled: true, contentTypes: ['manga'] },
    {
      id: 'comicvine',
      label: 'ComicVine',
      configured: true,
      enabled: true,
      contentTypes: ['comic'],
    },
  ],
  suwayomi: {
    sources: [
      {
        id: '10',
        displayName: 'Alpha Scans',
        lang: 'en',
        isNsfw: false,
        supportsLatest: true,
        preferredRank: 1,
      },
      {
        id: '20',
        displayName: 'Beta Comics',
        lang: 'en',
        isNsfw: false,
        supportsLatest: true,
        preferredRank: 0,
      },
      {
        id: '30',
        displayName: 'Gamma Reader',
        lang: 'ja',
        isNsfw: false,
        supportsLatest: false,
        preferredRank: 2,
      },
    ],
  },
};

function suwayomiResult(title: string, sourceId: string, sourceName: string, mangaId: number) {
  return {
    contentType: 'manga',
    sourceId: `suwayomi:${sourceId}:${mangaId}`,
    title,
    author: 'Some Author',
    coverUrl: `/api/v1/manga/${mangaId}/thumbnail`,
    source: 'suwayomi',
    detail: `${sourceName} · EN`,
    inLib: false,
    suwayomi: {
      sourceId,
      sourceName,
      lang: 'en',
      mangaId,
      url: `/m/${mangaId}`,
      realUrl: null,
      genres: [],
      status: 'ONGOING',
    },
  };
}

type Handler = (u: URL) => Response | Promise<Response> | undefined;

function stubFetch(handler: Handler = () => undefined) {
  const fn = vi.fn(async (input: string | URL | Request) => {
    const u = new URL(input.toString(), 'http://x');
    const custom = await handler(u);
    if (custom) return custom;
    if (u.pathname === '/api/discover/sources') return json(SOURCES_BODY);
    if (u.pathname === '/api/discover/browse') {
      return json({
        rows: [
          {
            id: 'trending',
            label: 'Trending now',
            meta: 'AniList',
            items: [
              {
                contentType: 'manga',
                sourceId: '1',
                title: 'Row Tile',
                source: 'anilist',
                detail: null,
                inLib: false,
              },
            ],
          },
        ],
      });
    }
    if (u.pathname === '/api/discover/search') return json({ results: [], tookMs: 3 });
    return json({}, 404);
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

function calls(fn: ReturnType<typeof stubFetch>, path: string): URL[] {
  return fn.mock.calls
    .map((c) => new URL(c[0].toString(), 'http://x'))
    .filter((u) => u.pathname === path);
}

function renderClient() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={qc}>
      <DiscoverClient />
    </QueryClientProvider>,
  );
}

async function pickProvider(label: string): Promise<void> {
  const combo = await screen.findByRole('combobox', { name: 'Provider' });
  // Wait for the provider list to load (options come from /api/discover/sources).
  await waitFor(() => {
    fireEvent.keyDown(combo, { key: 'Enter' });
    expect(screen.getByRole('option', { name: label })).toBeTruthy();
  });
  fireEvent.click(screen.getByRole('option', { name: label }));
}

async function pickSource(name: string): Promise<void> {
  fireEvent.click(await screen.findByRole('button', { name: /^Suwayomi source:/ }));
  const dialog = screen.getByRole('dialog', { name: 'Suwayomi sources' });
  fireEvent.click(within(dialog).getByRole('button', { name: new RegExp(name) }));
}

function search(q: string): void {
  const input = screen.getByPlaceholderText(/AniList/);
  fireEvent.change(input, { target: { value: q } });
  fireEvent.keyDown(input, { key: 'Enter' });
}

beforeEach(() => {
  window.localStorage.clear();
  // Radix Select needs these in jsdom.
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => undefined;
  Element.prototype.releasePointerCapture = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
      takeRecords(): IntersectionObserverEntry[] {
        return [];
      }
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Discover provider filter', () => {
  it('sends provider=mal on search after picking MyAnimeList', async () => {
    const fn = stubFetch();
    renderClient();
    await pickProvider('MyAnimeList');
    search('berserk');
    await waitFor(() => expect(calls(fn, '/api/discover/search').length).toBe(1));
    const u = calls(fn, '/api/discover/search')[0]!;
    expect(u.searchParams.get('q')).toBe('berserk');
    expect(u.searchParams.get('provider')).toBe('mal');
    expect(u.searchParams.has('sourceId')).toBe(false);
  });

  it('does not send a provider param under All providers', async () => {
    const fn = stubFetch();
    renderClient();
    await screen.findByRole('combobox', { name: 'Provider' });
    search('berserk');
    await waitFor(() => expect(calls(fn, '/api/discover/search').length).toBe(1));
    expect(calls(fn, '/api/discover/search')[0]!.searchParams.has('provider')).toBe(false);
  });

  it('pages a single Suwayomi source with Load more', async () => {
    const fn = stubFetch((u) => {
      if (u.pathname !== '/api/discover/search') return undefined;
      const page = u.searchParams.get('page') ?? '1';
      return page === '1'
        ? json({
            results: [suwayomiResult('First Page Manga', '20', 'Beta Comics', 1)],
            tookMs: 5,
            hasNextPage: true,
          })
        : json({
            results: [suwayomiResult('Second Page Manga', '20', 'Beta Comics', 2)],
            tookMs: 5,
            hasNextPage: false,
          });
    });
    renderClient();
    await pickProvider('Suwayomi');
    await pickSource('Beta Comics');
    search('solo');

    const loadMore = await screen.findByRole('button', { name: 'Load more' });
    const first = calls(fn, '/api/discover/search')[0]!;
    expect(first.searchParams.get('provider')).toBe('suwayomi');
    expect(first.searchParams.get('sourceId')).toBe('20');
    expect(screen.getAllByText('First Page Manga').length).toBeGreaterThan(0);

    fireEvent.click(loadMore);
    await waitFor(() => expect(screen.getAllByText('Second Page Manga').length).toBeGreaterThan(0));
    const second = calls(fn, '/api/discover/search')[1]!;
    expect(second.searchParams.get('page')).toBe('2');
    expect(second.searchParams.get('sourceId')).toBe('20');
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
    // The Suwayomi cover goes through the thumbnail proxy.
    const img = document.querySelector('img[src^="/api/suwayomi/thumbnail"]');
    expect(img).toBeTruthy();
  });

  it('groups all-source Suwayomi results by source in preferred order, with a per-source Retry', async () => {
    let failing = true;
    const fn = stubFetch((u) => {
      if (u.pathname !== '/api/discover/search') return undefined;
      return json({
        results: [
          suwayomiResult('Alpha Title', '10', 'Alpha Scans', 1),
          suwayomiResult('Beta Title', '20', 'Beta Comics', 2),
          ...(failing ? [] : [suwayomiResult('Gamma Title', '30', 'Gamma Reader', 3)]),
        ],
        tookMs: 9,
        ...(failing ? { errors: { 'suwayomi:30': 'Cloudflare challenge' } } : {}),
      });
    });
    renderClient();
    await pickProvider('Suwayomi');
    search('one piece');

    const headings = await screen.findAllByRole('heading', { level: 3 });
    expect(headings.map((h) => h.textContent)).toEqual([
      expect.stringContaining('Beta Comics'),
      expect.stringContaining('Alpha Scans'),
      expect.stringContaining('Gamma Reader'),
    ]);
    const first = calls(fn, '/api/discover/search')[0]!;
    expect(first.searchParams.get('provider')).toBe('suwayomi');
    expect(first.searchParams.has('sourceId')).toBe(false);
    expect(screen.getByText(/Cloudflare challenge/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();

    failing = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.getAllByText('Gamma Title').length).toBeGreaterThan(0));
    expect(screen.queryByText(/Cloudflare challenge/)).toBeNull();
  });

  it('prompts to pick a source when browsing Suwayomi without one', async () => {
    const fn = stubFetch();
    renderClient();
    await pickProvider('Suwayomi');
    expect(
      await screen.findByText('Pick a source to browse its Popular and Latest lists.'),
    ).toBeTruthy();
    expect(
      calls(fn, '/api/discover/browse').some((u) => u.searchParams.get('provider') === 'suwayomi'),
    ).toBe(false);
  });

  it('browses a Suwayomi source as Popular and Latest rows; See all passes the source', async () => {
    const fn = stubFetch((u) => {
      if (u.pathname === '/api/discover/browse' && u.searchParams.get('provider') === 'suwayomi') {
        return json({
          rows: [
            {
              id: 'suwayomi-popular',
              label: 'Popular',
              meta: 'Beta Comics · EN',
              items: [suwayomiResult('Popular Pick', '20', 'Beta Comics', 5)],
            },
            {
              id: 'suwayomi-latest',
              label: 'Latest',
              meta: 'Beta Comics · EN',
              items: [suwayomiResult('Latest Pick', '20', 'Beta Comics', 6)],
            },
          ],
        });
      }
      if (u.pathname === '/api/discover/category') {
        return json({
          items: [suwayomiResult('Category Pick', '20', 'Beta Comics', 7)],
          hasMore: false,
        });
      }
      return undefined;
    });
    renderClient();
    await pickProvider('Suwayomi');
    await pickSource('Beta Comics');

    expect(await screen.findByText('Popular')).toBeTruthy();
    expect(screen.getByText('Latest')).toBeTruthy();
    expect(screen.getAllByText('Popular Pick').length).toBeGreaterThan(0);
    const browse = calls(fn, '/api/discover/browse').find(
      (u) => u.searchParams.get('provider') === 'suwayomi',
    )!;
    expect(browse.searchParams.get('sourceId')).toBe('20');

    fireEvent.click(screen.getAllByText(/See all/)[0]!);
    await waitFor(() => expect(screen.getAllByText('Category Pick').length).toBeGreaterThan(0));
    const cat = calls(fn, '/api/discover/category')[0]!;
    expect(cat.searchParams.get('row')).toBe('suwayomi-popular');
    expect(cat.searchParams.get('sourceId')).toBe('20');
  });

  it('shows the browse error with Retry when every Suwayomi row fails', async () => {
    let fail = true;
    stubFetch((u) => {
      if (u.pathname === '/api/discover/browse' && u.searchParams.get('provider') === 'suwayomi') {
        return fail
          ? json({ error: 'Source is down' }, 502)
          : json({
              rows: [
                {
                  id: 'suwayomi-popular',
                  label: 'Popular',
                  meta: 'Beta Comics · EN',
                  items: [suwayomiResult('Back Up', '20', 'Beta Comics', 8)],
                },
              ],
            });
      }
      return undefined;
    });
    renderClient();
    await pickProvider('Suwayomi');
    await pickSource('Beta Comics');
    expect(await screen.findByText(/Source is down/)).toBeTruthy();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.getAllByText('Back Up').length).toBeGreaterThan(0));
  });

  it('says a provider with no browse rows should search instead', async () => {
    stubFetch((u) => {
      if (u.pathname === '/api/discover/browse' && u.searchParams.get('provider') === 'mal') {
        return json({ rows: [] });
      }
      return undefined;
    });
    renderClient();
    await pickProvider('MyAnimeList');
    expect(
      await screen.findByText("Browse lists aren't available for this provider."),
    ).toBeTruthy();
  });

  it('browses the first type a provider serves under the All chip (ComicVine -> comic)', async () => {
    window.localStorage.setItem('bookkeeprr.discover.type', JSON.stringify('all'));
    const fn = stubFetch();
    renderClient();
    await pickProvider('ComicVine');
    await waitFor(() =>
      expect(
        calls(fn, '/api/discover/browse').some(
          (u) => u.searchParams.get('provider') === 'comicvine',
        ),
      ).toBe(true),
    );
    const browse = calls(fn, '/api/discover/browse').filter(
      (u) => u.searchParams.get('provider') === 'comicvine',
    );
    expect(browse.every((u) => u.searchParams.get('contentType') === 'comic')).toBe(true);
  });

  it('shows the error line with Retry, not the empty copy, when a provider browse fails', async () => {
    let fail = true;
    stubFetch((u) => {
      if (u.pathname === '/api/discover/browse' && u.searchParams.get('provider') === 'mal') {
        return fail
          ? json({ error: 'browse failed' }, 500)
          : json({
              rows: [
                {
                  id: 'popular',
                  label: 'Popular now',
                  meta: 'MyAnimeList',
                  items: [
                    {
                      contentType: 'manga',
                      sourceId: '9',
                      title: 'Recovered Tile',
                      source: 'mal',
                      detail: null,
                      inLib: false,
                    },
                  ],
                },
              ],
            });
      }
      return undefined;
    });
    renderClient();
    await pickProvider('MyAnimeList');
    expect(await screen.findByText('browse failed')).toBeTruthy();
    expect(screen.queryByText("Browse lists aren't available for this provider.")).toBeNull();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.getAllByText('Recovered Tile').length).toBeGreaterThan(0));
  });

  it('renders a Suwayomi item repeated across Load more pages once', async () => {
    stubFetch((u) => {
      if (u.pathname !== '/api/discover/search') return undefined;
      const page = u.searchParams.get('page') ?? '1';
      return page === '1'
        ? json({
            results: [suwayomiResult('Repeated Manga', '20', 'Beta Comics', 1)],
            tookMs: 5,
            hasNextPage: true,
          })
        : json({
            results: [
              suwayomiResult('Repeated Manga', '20', 'Beta Comics', 1),
              suwayomiResult('Fresh Manga', '20', 'Beta Comics', 2),
            ],
            tookMs: 5,
            hasNextPage: false,
          });
    });
    renderClient();
    await pickProvider('Suwayomi');
    await pickSource('Beta Comics');
    search('repeat');
    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(screen.getAllByText('Fresh Manga').length).toBeGreaterThan(0));
    expect(screen.getAllByText('Repeated Manga').length).toBe(
      screen.getAllByText('Fresh Manga').length,
    );
  });

  it('starts again at page 1 when the source changes', async () => {
    const fn = stubFetch((u) => {
      if (u.pathname !== '/api/discover/search') return undefined;
      const src = u.searchParams.get('sourceId') ?? '';
      const page = Number(u.searchParams.get('page') ?? '1');
      return json({
        results: [
          suwayomiResult(`Item ${src}-${page}`, src, 'Some Source', Number(src) * 10 + page),
        ],
        tookMs: 5,
        hasNextPage: true,
      });
    });
    renderClient();
    await pickProvider('Suwayomi');
    await pickSource('Beta Comics');
    search('reset');
    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(screen.getAllByText('Item 20-2').length).toBeGreaterThan(0));

    await pickSource('Alpha Scans');
    await waitFor(() => expect(screen.getAllByText('Item 10-1').length).toBeGreaterThan(0));
    const searches = calls(fn, '/api/discover/search');
    const last = searches[searches.length - 1]!;
    expect(last.searchParams.get('sourceId')).toBe('10');
    expect(last.searchParams.has('page')).toBe(false);
    expect(screen.queryAllByText('Item 20-2').length).toBe(0);
    expect(searches.filter((u) => u.searchParams.get('sourceId') === '10').length).toBe(1);
  });

  it('shows the Suwayomi connection error on the page, not just in the source list', async () => {
    let down = true;
    stubFetch((u) =>
      u.pathname === '/api/discover/sources' && down
        ? json({
            ...SOURCES_BODY,
            suwayomi: { sources: [], error: 'Suwayomi request failed: down' },
          })
        : undefined,
    );
    renderClient();
    await pickProvider('Suwayomi');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Suwayomi request failed: down');
    expect(
      within(alert).getByRole('link', { name: 'Suwayomi settings' }).getAttribute('href'),
    ).toBe('/settings/suwayomi');
    expect(screen.queryByRole('dialog', { name: 'Suwayomi sources' })).toBeNull();
    down = false;
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(
      await screen.findByText('Pick a source to browse its Popular and Latest lists.'),
    ).toBeTruthy();
  });

  it('says to pick a source or set preferred ones when All sources has none to search', async () => {
    stubFetch((u) =>
      u.pathname === '/api/discover/sources'
        ? json({
            ...SOURCES_BODY,
            suwayomi: {
              sources: SOURCES_BODY.suwayomi.sources.map((x) => ({ ...x, preferredRank: null })),
            },
          })
        : undefined,
    );
    renderClient();
    await pickProvider('Suwayomi');
    search('anything');
    expect(await screen.findByText('No preferred Suwayomi sources to search')).toBeTruthy();
    expect(screen.getByText(/set preferred sources in Settings > Suwayomi/)).toBeTruthy();
    expect(screen.queryByText(/Try clearing filters/)).toBeNull();
  });
});

describe('Discover content type + provider errors', () => {
  const ebook = {
    contentType: 'ebook',
    sourceId: 'OL1W',
    title: 'Dune',
    author: 'Frank Herbert',
    coverUrl: null,
    source: 'openlibrary',
    detail: null,
    inLib: false,
  };

  it('sends the selected content type with the search', async () => {
    window.localStorage.setItem('bookkeeprr.discover.type', JSON.stringify('ebook'));
    const fn = stubFetch();
    renderClient();
    await screen.findByRole('combobox', { name: 'Provider' });
    search('dune');
    await waitFor(() => expect(calls(fn, '/api/discover/search').length).toBe(1));
    expect(calls(fn, '/api/discover/search')[0]!.searchParams.get('contentType')).toBe('ebook');
  });

  it('omits contentType under All and re-searches when another type is picked', async () => {
    window.localStorage.setItem('bookkeeprr.discover.type', JSON.stringify('all'));
    const fn = stubFetch((u) =>
      u.pathname === '/api/discover/search' ? json({ results: [ebook], tookMs: 3 }) : undefined,
    );
    renderClient();
    await screen.findByRole('combobox', { name: 'Provider' });
    search('dune');
    await screen.findAllByText('Dune');
    expect(calls(fn, '/api/discover/search')[0]!.searchParams.has('contentType')).toBe(false);
    const typeFilter = screen.getByRole('group', { name: 'Filter by content type' });
    fireEvent.click(within(typeFilter).getByRole('button', { name: /eBook/ }));
    await waitFor(() =>
      expect(
        calls(fn, '/api/discover/search').some(
          (u) => u.searchParams.get('contentType') === 'ebook',
        ),
      ).toBe(true),
    );
  });

  it('names failed providers in a notice and keeps the other results', async () => {
    window.localStorage.setItem('bookkeeprr.discover.type', JSON.stringify('ebook'));
    stubFetch((u) =>
      u.pathname === '/api/discover/search'
        ? json({
            results: [ebook],
            tookMs: 3,
            providerErrors: [
              { provider: 'googlebooks', contentType: 'ebook', message: 'HTTP 429' },
            ],
          })
        : undefined,
    );
    renderClient();
    await screen.findByRole('combobox', { name: 'Provider' });
    search('dune');
    const notice = await screen.findByTestId('discover-provider-errors');
    expect(notice.textContent).toMatch(/Couldn.t reach Google Books/);
    expect(notice.textContent).toMatch(/HTTP 429/);
    expect(screen.getAllByText('Dune').length).toBeGreaterThan(0);
  });

  it('shows no notice when every provider answered', async () => {
    stubFetch((u) =>
      u.pathname === '/api/discover/search'
        ? json({ results: [], tookMs: 3, providerErrors: [] })
        : undefined,
    );
    renderClient();
    await screen.findByRole('combobox', { name: 'Provider' });
    search('dune');
    await screen.findByText(/No matches/);
    expect(screen.queryByTestId('discover-provider-errors')).toBeNull();
  });

  it('names a provider that failed while browsing and keeps the loaded rows', async () => {
    stubFetch((u) =>
      u.pathname === '/api/discover/browse'
        ? json({
            rows: [
              {
                id: 'trending',
                label: 'Trending now',
                meta: 'AniList',
                items: [
                  {
                    contentType: 'manga',
                    sourceId: '1',
                    title: 'Row Tile',
                    source: 'anilist',
                    detail: null,
                    inLib: false,
                  },
                ],
              },
            ],
            providerErrors: [{ provider: 'anilist', contentType: 'manga', message: 'timed out' }],
          })
        : undefined,
    );
    renderClient();
    const notice = await screen.findByTestId('discover-provider-errors');
    expect(notice.textContent).toMatch(/Couldn.t reach AniList/);
    expect(screen.getAllByText('Row Tile').length).toBeGreaterThan(0);
  });
});
