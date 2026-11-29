/** @vitest-environment jsdom */
// Long chapter and release lists render through a virtualized list, so a
// series with thousands of chapters or releases does not mount every row.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('@/lib/api-fetch', () => ({
  apiFetch: vi.fn(async (url: string) => {
    if (String(url).endsWith('/releases')) {
      const releases = Array.from({ length: 400 }, (_, i) => ({
        id: i + 1,
        title: `Release ${i + 1}`,
        link: '',
        groupName: null,
        language: null,
        targetKind: 'chapter',
        targetLow: i + 1,
        targetHigh: i + 1,
        sizeBytes: 1024,
        seeders: 1,
        publishedAt: '2026-01-01T00:00:00Z',
        score: 50,
        ownership: 'none',
        indexerName: 'Nyaa',
        indexerKind: 'torznab',
      }));
      return new Response(JSON.stringify({ releases }), { status: 200 });
    }
    return new Response('{}', { status: 200 });
  }),
}));

import { ChaptersTab } from '@/app/(app)/library/[id]/tabs/ChaptersTab';
import { SearchReleasesDialog } from '@/components/series/SearchReleasesDialog';
import type { ChapterItem } from '@/app/(app)/library/[id]/view-model';

afterEach(cleanup);

const chapters = (n: number): ChapterItem[] =>
  Array.from({ length: n }, (_, i) => ({
    id: i + 1,
    numberText: String(i + 1),
    numberSort: i + 1,
    title: `Chapter ${i + 1}`,
    released: null,
    volumeNumber: null,
    present: false,
    downloading: false,
    readHref: null,
    file: null,
    volumeFileId: null,
  }));

describe('long lists are virtualized', () => {
  it('a short chapter list renders every row', () => {
    render(<ChaptersTab seriesId={1} contentType="manga" items={chapters(20)} onFind={() => {}} />);
    expect(screen.getAllByTestId(/^chapter-/)).toHaveLength(20);
  });

  it('a long chapter list does not mount every row', () => {
    render(
      <ChaptersTab seriesId={1} contentType="manga" items={chapters(250)} onFind={() => {}} />,
    );
    expect(screen.queryAllByTestId(/^chapter-/).length).toBeLessThan(100);
    expect(screen.getByTestId('chapters-virtual')).toBeTruthy();
  });

  it('a long release list does not mount every row', async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <SearchReleasesDialog
          seriesId={1}
          contentType="manga"
          open
          onOpenChange={() => {}}
          focus={{ label: 'everything' }}
        />
      </QueryClientProvider>,
    );
    expect(await screen.findByTestId('releases-virtual')).toBeTruthy();
    expect(screen.queryAllByText(/^Release \d+$/).length).toBeLessThan(100);
    expect(screen.getByText('400 releases')).toBeTruthy();
  });
});
