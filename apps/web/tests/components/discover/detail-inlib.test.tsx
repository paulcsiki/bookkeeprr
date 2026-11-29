/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { DiscoverResult } from '@/server/discover/search';
import type { SeriesRow } from '@/server/db/schema';
import { cardMetaLine } from '@/components/library/seriesMeta';

let inLibFlag = false;
vi.mock('@/components/add/useAddInfra', () => ({
  useAddInfra: () => ({
    addingKey: null,
    sheetTarget: null,
    setSheetTarget: () => {},
    isInLib: () => inLibFlag,
    isAdded: () => false,
    markAdded: () => {},
    seriesIdFor: (r: { inLibSeriesId?: number | null }) => r.inLibSeriesId ?? null,
    openConfigure: () => {},
    quickAdd: async () => {},
  }),
}));
vi.mock('@/components/suwayomi/api', () => ({
  SUWAYOMI_KEYS: { manga: (id: number) => ['suwayomi', 'manga', id] },
  getSuwayomiManga: async () => ({
    mangaId: 7,
    title: 'Saga',
    author: null,
    description: null,
    genres: [],
    status: 'ONGOING',
    chapterCount: 40,
  }),
}));
vi.mock('@/components/suwayomi/SuwayomiThumb', () => ({ SuwayomiThumb: () => null }));
vi.mock('@/components/suwayomi/SuwayomiAddFlow', () => ({ SuwayomiAddFlow: () => null }));
vi.mock('@/components/add/ConfigureSheet', () => ({ ConfigureSheet: () => null }));

import { DiscoverDetailDialog } from '@/app/(app)/discover/DiscoverDetailDialog';

const seriesBody = {
  id: 7,
  contentType: 'manga',
  granularity: 'volume',
  status: 'ongoing',
  totalVolumes: 10,
  totalChapters: null,
  ownedThroughChapter: null,
  volumes: 10,
  downloaded: 4,
};
const expectedMeta = cardMetaLine(
  seriesBody as unknown as SeriesRow,
  { owned: 4, total: 10 },
  null,
  null,
);

function mockFetch(seriesStatus: number): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (String(url).startsWith('/api/series/7')) {
        return seriesStatus === 200
          ? new Response(JSON.stringify(seriesBody), { status: 200 })
          : new Response('{}', { status: seriesStatus });
      }
      return new Response('{}', { status: 200 });
    }),
  );
}

function base(over: Partial<DiscoverResult>): DiscoverResult {
  return {
    contentType: 'manga',
    sourceId: '1',
    title: 'Berserk',
    year: 1989,
    source: 'anilist',
    detail: '',
    inLib: false,
    inLibSeriesId: null,
    ...over,
  } as DiscoverResult;
}

function renderDialog(result: DiscoverResult): void {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <DiscoverDetailDialog result={result} open onOpenChange={() => {}} />
    </QueryClientProvider>,
  );
}

describe('DiscoverDetailDialog in-library link', () => {
  beforeEach(() => {
    inLibFlag = false;
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('links the badge and footer to the library series', async () => {
    inLibFlag = true;
    mockFetch(200);
    renderDialog(base({ inLib: true, inLibSeriesId: 7 }));
    const links = await screen.findAllByRole('link');
    const hrefs = links.map((l) => l.getAttribute('href'));
    expect(hrefs.filter((h) => h === '/library/7').length).toBe(2);
    expect(screen.getByRole('link', { name: /Open in library/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /In library/ })).toBeTruthy();
  });

  it('shows the cardMetaLine summary', async () => {
    inLibFlag = true;
    mockFetch(200);
    renderDialog(base({ inLib: true, inLibSeriesId: 7 }));
    expect(await screen.findByText(expectedMeta)).toBeTruthy();
  });

  it('falls back to the plain badge on a 404', async () => {
    inLibFlag = true;
    mockFetch(404);
    renderDialog(base({ inLib: true, inLibSeriesId: 7 }));
    expect(await screen.findAllByText('In library')).toBeTruthy();
    await waitFor(() =>
      expect(
        vi.mocked(fetch).mock.calls.some((c) => String(c[0]).startsWith('/api/series/7')),
      ).toBe(true),
    );
    expect(screen.queryAllByRole('link').length).toBe(0);
  });

  it('keeps the Add button when not in the library', async () => {
    mockFetch(200);
    renderDialog(base({}));
    expect(await screen.findByRole('button', { name: 'Add' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Open in library/ })).toBeNull();
  });

  it('keeps Suwayomi behaviour: Add until added here, no link without a series id', async () => {
    inLibFlag = true;
    mockFetch(200);
    renderDialog(
      base({
        contentType: 'comic',
        source: 'suwayomi',
        sourceId: 'suwayomi:7',
        inLib: true,
        suwayomi: {
          sourceId: 's',
          sourceName: 'Src',
          lang: 'en',
          mangaId: 7,
          url: '/x',
          realUrl: null,
          genres: [],
          status: 'ONGOING',
        },
      } as Partial<DiscoverResult>),
    );
    expect(await screen.findByRole('button', { name: 'Add' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Open in library/ })).toBeNull();
  });
});

describe('DiscoverDetailDialog without a detail source', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('says details are unavailable for a NovelUpdates result and skips the lookup', async () => {
    const fetchSpy = vi.fn(async (_url: string) => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchSpy);
    renderDialog(
      base({ contentType: 'light_novel', source: 'novelupdates', sourceId: 'nu:solo-leveling' }),
    );
    expect(await screen.findByTestId('discover-detail-unavailable')).toBeTruthy();
    expect(fetchSpy.mock.calls.some((c) => String(c[0]).startsWith('/api/discover/detail'))).toBe(
      false,
    );
  });
});
