/** @vitest-environment jsdom */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const apiFetch = vi.fn();
vi.mock('@/lib/api-fetch', () => ({ apiFetch: (...args: unknown[]) => apiFetch(...args) }));

import { VolumesEmptyState, ChaptersEmptyState } from '@/app/(app)/library/[id]/tabs/TabEmptyState';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function renderWithClient(node: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(<QueryClientProvider client={qc}>{node}</QueryClientProvider>);
}

describe('VolumesEmptyState', () => {
  beforeEach(() => apiFetch.mockReset());

  it('shows the idle hint when no relevant job is running', async () => {
    apiFetch.mockImplementation(async () => json({ running: false, kinds: [] }));
    renderWithClient(<VolumesEmptyState seriesId={1} />);
    await waitFor(() => {
      expect(screen.queryByText('No volumes yet')).toBeTruthy();
    });
    expect(
      screen.queryByText('Volumes show up once metadata loads or you import a release.'),
    ).toBeTruthy();
  });

  it('shows the fetching spinner when a volume job is running', async () => {
    apiFetch.mockImplementation(async () =>
      json({ running: true, kinds: ['mangadex_volume_hydrate'] }),
    );
    renderWithClient(<VolumesEmptyState seriesId={1} />);
    await waitFor(() => {
      expect(screen.queryByText('Fetching volumes…')).toBeTruthy();
    });
  });
});

describe('ChaptersEmptyState', () => {
  beforeEach(() => apiFetch.mockReset());

  it('shows the idle hint when no sync is running', async () => {
    apiFetch.mockImplementation(async () => json({ running: false, kinds: [] }));
    renderWithClient(<ChaptersEmptyState seriesId={1} totalChapters={12} />);
    await waitFor(() => {
      expect(screen.queryByText('No chapters yet')).toBeTruthy();
    });
    expect(screen.queryByText(/0 of 12 chapters synced/)).toBeTruthy();
  });

  it('shows the syncing spinner when a chapter-sync job is running', async () => {
    apiFetch.mockImplementation(async () =>
      json({ running: true, kinds: ['novel_updates_chapter_sync'] }),
    );
    renderWithClient(<ChaptersEmptyState seriesId={1} totalChapters={null} />);
    await waitFor(() => {
      expect(screen.queryByText('Syncing chapters…')).toBeTruthy();
    });
  });
});

describe('VolumesEmptyState per content type', () => {
  beforeEach(() => apiFetch.mockReset());
  it('comics talk about issues', async () => {
    apiFetch.mockImplementation(async () => json({ running: false, kinds: [] }));
    renderWithClient(<VolumesEmptyState seriesId={1} contentType="comic" />);
    await waitFor(() => expect(screen.queryByText('No issues yet')).toBeTruthy());
  });
});
