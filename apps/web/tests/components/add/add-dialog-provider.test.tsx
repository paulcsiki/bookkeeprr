/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AddDialog } from '@/components/add/AddDialog';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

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
  ],
  suwayomi: {
    sources: [
      {
        id: '10',
        displayName: 'Alpha Scans',
        lang: 'en',
        isNsfw: false,
        supportsLatest: true,
        preferredRank: 0,
      },
    ],
  },
};

const SUWAYOMI_ROW = {
  contentType: 'manga',
  sourceId: 'suwayomi:10:5',
  title: 'Source Manga',
  coverUrl: '/api/v1/manga/5/thumbnail',
  source: 'suwayomi',
  detail: 'Alpha Scans · EN',
  inLib: false,
  suwayomi: {
    sourceId: '10',
    sourceName: 'Alpha Scans',
    lang: 'en',
    mangaId: 5,
    url: '/m/5',
    realUrl: null,
    genres: [],
    status: 'ONGOING',
  },
};

function stubFetch(search?: (u: URL) => Response) {
  const fn = vi.fn(async (input: string | URL | Request) => {
    const u = new URL(input.toString(), 'http://x');
    if (u.pathname === '/api/discover/sources') return json(SOURCES_BODY);
    if (search && u.pathname === '/api/discover/search') return search(u);
    if (u.pathname === '/api/discover/search') {
      return json({
        results: u.searchParams.get('provider') === 'suwayomi' ? [SUWAYOMI_ROW] : [],
        tookMs: 4,
      });
    }
    if (u.pathname === '/api/suwayomi/match') return json({ candidates: [], libraryMatches: {} });
    if (u.pathname === '/api/quality-profiles') return json([]);
    if (u.pathname === '/api/library/groups') return json({ groups: [] });
    return json({}, 404);
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

function searchCalls(fn: ReturnType<typeof stubFetch>): URL[] {
  return fn.mock.calls
    .map((c) => new URL(c[0].toString(), 'http://x'))
    .filter((u) => u.pathname === '/api/discover/search');
}

function renderDialog() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={qc}>
      <AddDialog open onOpenChange={() => undefined} />
    </QueryClientProvider>,
  );
}

async function pickProvider(label: string): Promise<void> {
  const combo = await screen.findByRole('combobox', { name: 'Provider' });
  await waitFor(() => {
    fireEvent.keyDown(combo, { key: 'Enter' });
    expect(screen.getByRole('option', { name: label })).toBeTruthy();
  });
  fireEvent.click(screen.getByRole('option', { name: label }));
}

function type(q: string): void {
  fireEvent.change(screen.getByPlaceholderText('Search by title…'), { target: { value: q } });
}

beforeEach(() => {
  window.localStorage.clear();
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => undefined;
  Element.prototype.releasePointerCapture = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Add dialog provider filter', () => {
  it('sends provider=anilist after picking AniList', async () => {
    const fn = stubFetch();
    renderDialog();
    await pickProvider('AniList');
    type('berserk');
    await waitFor(() => expect(searchCalls(fn).length).toBe(1));
    const u = searchCalls(fn)[0]!;
    expect(u.searchParams.get('provider')).toBe('anilist');
    expect(u.searchParams.has('sourceId')).toBe(false);
  });

  it('sends provider and sourceId for Suwayomi with a source', async () => {
    const fn = stubFetch();
    renderDialog();
    await pickProvider('Suwayomi');
    fireEvent.click(await screen.findByRole('button', { name: /^Suwayomi source:/ }));
    const list = screen.getByRole('dialog', { name: 'Suwayomi sources' });
    fireEvent.click(within(list).getByRole('button', { name: /Alpha Scans/ }));
    type('source');
    await waitFor(() => expect(searchCalls(fn).length).toBe(1));
    const u = searchCalls(fn)[0]!;
    expect(u.searchParams.get('provider')).toBe('suwayomi');
    expect(u.searchParams.get('sourceId')).toBe('10');
  });

  it('shows a Suwayomi row with only Add, which opens the match step', async () => {
    stubFetch();
    renderDialog();
    await pickProvider('Suwayomi');
    type('source');
    expect((await screen.findAllByText('Source Manga')).length).toBeGreaterThan(0);
    expect(screen.getByText('Alpha Scans · EN')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'More add options' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByText(/^Match Source Manga/)).toBeTruthy();
  });

  it('keeps Add on a Suwayomi row the server guessed is in the library', async () => {
    stubFetch(() => json({ results: [{ ...SUWAYOMI_ROW, inLib: true }], tookMs: 4 }));
    renderDialog();
    await pickProvider('Suwayomi');
    type('source');
    expect((await screen.findAllByText('Source Manga')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'View' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByText(/^Match Source Manga/)).toBeTruthy();
  });

  it('shows a failed Suwayomi search with Retry instead of No matches', async () => {
    let fail = true;
    const fn = stubFetch(() =>
      fail
        ? json({ error: 'Suwayomi is not configured' }, 409)
        : json({ results: [SUWAYOMI_ROW], tookMs: 4 }),
    );
    renderDialog();
    await pickProvider('Suwayomi');
    type('source');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Suwayomi is not configured');
    expect(screen.queryByText('No matches')).toBeNull();
    fail = false;
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(searchCalls(fn).length).toBe(2));
    expect((await screen.findAllByText('Source Manga')).length).toBeGreaterThan(0);
  });

  it('names a failed Suwayomi source instead of its raw key', async () => {
    stubFetch(() =>
      json({ results: [], tookMs: 4, errors: { 'suwayomi:10': 'timed out after 20000ms' } }),
    );
    renderDialog();
    await pickProvider('Suwayomi');
    type('source');
    expect(await screen.findByText(/Some sources unavailable: Alpha Scans/)).toBeTruthy();
    expect(screen.queryByText(/suwayomi:10/)).toBeNull();
  });

  it('names providers that failed only in providerErrors (MyAnimeList, Apple Books)', async () => {
    stubFetch(() =>
      json({
        results: [],
        tookMs: 4,
        errors: {},
        providerErrors: [
          { provider: 'mal', contentType: 'manga', message: 'HTTP 503' },
          { provider: 'itunes', contentType: 'audiobook', message: 'timed out' },
        ],
      }),
    );
    renderDialog();
    type('berserk');
    expect(
      await screen.findByText(/Some sources unavailable: MyAnimeList, Apple Books/),
    ).toBeTruthy();
  });

  it('shows a not-configured hint with a settings link, not an outage line', async () => {
    stubFetch(() =>
      json({
        results: [],
        tookMs: 4,
        providerErrors: [],
        notConfigured: [
          { provider: 'comicvine', contentType: 'comic', settingsPath: '/settings/metadata' },
        ],
      }),
    );
    renderDialog();
    type('saga');
    const hint = await screen.findByTestId('discover-not-configured');
    expect(hint.textContent).toContain('ComicVine is not set up');
    expect(within(hint).getByRole('link', { name: 'Set it up' }).getAttribute('href')).toBe(
      '/settings/metadata',
    );
    expect(screen.queryByText(/Some sources unavailable/)).toBeNull();
  });
});
