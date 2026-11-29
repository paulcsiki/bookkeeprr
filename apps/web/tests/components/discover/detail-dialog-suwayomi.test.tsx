/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { DiscoverResult } from '@/server/discover/search';

vi.mock('@/components/add/useAddInfra', () => ({
  useAddInfra: () => ({
    addingKey: null,
    sheetTarget: null,
    setSheetTarget: () => {},
    isInLib: () => false,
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
    author: 'Vaughan',
    description: 'Space opera.',
    genres: ['Sci-Fi'],
    status: 'ONGOING',
    chapterCount: 40,
  }),
}));
vi.mock('@/components/suwayomi/SuwayomiThumb', () => ({ SuwayomiThumb: () => null }));
vi.mock('@/components/suwayomi/SuwayomiAddFlow', () => ({ SuwayomiAddFlow: () => null }));
vi.mock('@/components/add/ConfigureSheet', () => ({ ConfigureSheet: () => null }));

import { DiscoverDetailDialog } from '@/app/(app)/discover/DiscoverDetailDialog';

describe('DiscoverDetailDialog with a Suwayomi comic', () => {
  it('shows the chapter count in the stats strip', async () => {
    const result = {
      contentType: 'comic',
      sourceId: 'suwayomi:7',
      title: 'Saga',
      year: 2012,
      source: 'suwayomi',
      detail: '',
      inLib: false,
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
    } as DiscoverResult;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <DiscoverDetailDialog result={result} open onOpenChange={() => {}} />
      </QueryClientProvider>,
    );
    expect(await screen.findByText('40 chapters')).toBeTruthy();
    expect(screen.getByText('2012 - ONGOING')).toBeTruthy();
  });
});
