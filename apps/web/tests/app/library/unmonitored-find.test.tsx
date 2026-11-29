/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { LibraryFileRow, SeriesRow, VolumeRow } from '@/server/db/schema';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => '/library/1',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() } }));
vi.mock('@/components/shell/BreadcrumbLabels', () => ({ useBreadcrumbLabel: () => undefined }));
vi.mock('@/components/library/groups/useLibraryGroups', () => ({
  useLibraryGroups: () => ({ groups: [], loading: false }),
}));

const unit = (unitId: number, state: string) => ({
  unitId,
  kind: 'volume',
  number: unitId,
  state,
  progress: null,
  speedBps: null,
  etaSeconds: null,
  releaseTitle: null,
  client: null,
  downloadId: null,
  updatedAt: null,
});

vi.mock('@/lib/api-fetch', () => ({
  apiFetch: vi.fn(async (url: string) => {
    if (String(url).includes('hydration-status')) {
      return new Response(JSON.stringify({ running: false, kinds: [] }), { status: 200 });
    }
    if (String(url).includes('/acquisition')) {
      return new Response(
        JSON.stringify({
          seriesId: 1,
          unitTargeting: 'exact',
          jobs: { searching: false, importing: false, hydrating: false },
          units: [unit(1, 'owned'), unit(2, 'unmonitored'), unit(3, 'unmonitored')],
          counts: { owned: 1, total: 3, inFlight: 0 },
        }),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({}), { status: 200 });
  }),
}));

import { SeriesDetail } from '@/app/(app)/library/[id]/SeriesDetail';

const vol = (id: number): VolumeRow =>
  ({ id, seriesId: 1, number: id, title: null, releaseDate: null, metadataJson: '{}' }) as VolumeRow;

describe('unmonitored series keep their Find controls after the poll', () => {
  it('shows per-tile Find, Find all missing and Find missing (2)', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <SeriesDetail
          series={
            {
              id: 1,
              contentType: 'manga',
              granularity: 'volume',
              status: 'releasing',
              monitoring: 'none',
              titleEnglish: 'Chainsaw Man',
              titleRomaji: null,
              titleNative: null,
              author: null,
              narrator: null,
              description: null,
              coverUrl: null,
              totalVolumes: null,
              totalChapters: null,
              runtimeMinutes: null,
              pageCount: null,
              ownedThroughChapter: null,
              rootPath: '/media/manga/Chainsaw Man',
              qualityProfileId: 1,
              groupId: null,
              extraSearchTermsJson: '[]',
              addedAt: new Date('2025-01-04T00:00:00Z'),
              anilistId: 105778,
            } as SeriesRow
          }
          volumes={[vol(1), vol(2), vol(3)]}
          chapters={[]}
          libraryFiles={[
            {
              id: 10,
              seriesId: 1,
              volumeId: 1,
              chapterId: null,
              path: '/m/1.cbz',
              sizeBytes: 1024,
              bundledChapterIdsJson: null,
            } as LibraryFileRow,
          ]}
          qualityProfiles={[]}
        />
      </QueryClientProvider>,
    );
    fireEvent.mouseDown(screen.getByRole('tab', { name: /Volumes/ }), { button: 0 });
    await waitFor(() =>
      expect(screen.getByTestId('volume-2').getAttribute('data-state')).toBe('unmonitored'),
    );
    expect(screen.getByTestId('volume-3').getAttribute('data-state')).toBe('unmonitored');
    expect(screen.getByTestId('volume-2').textContent).toContain('Not monitored');
    expect(screen.getByRole('button', { name: 'Find Volume 2' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Find Volume 3' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Find all missing/ })).toBeTruthy();
    const hero = within(screen.getByTestId('series-hero'));
    expect(hero.getByRole('button', { name: 'Find missing (2)' })).toBeTruthy();
  });
});
