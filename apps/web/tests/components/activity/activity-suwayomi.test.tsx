/** @vitest-environment jsdom */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const apiFetch = vi.fn();
vi.mock('@/lib/api-fetch', () => ({ apiFetch: (...args: unknown[]) => apiFetch(...args) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

vi.mock('@/components/add/AddDialogProvider', () => ({
  useAddDialog: () => ({ isOpen: false, open: vi.fn(), close: vi.fn() }),
}));

import { ActivityList } from '@/app/(app)/activity/ActivityList';

const base = {
  addedAt: '2026-11-01T00:00:00Z',
  completedAt: null,
  importedAt: null,
  error: null,
  release: { id: 1, title: 'Ch 45', indexerGuid: 'g', indexerName: null, indexerKind: null },
  series: { id: 1, title: 'Series' },
};
const suwayomiRow = {
  ...base,
  id: 1,
  client: 'suwayomi',
  clientRef: '3:45',
  status: 'downloading',
  progress: 0.5,
  suwayomiSourceName: 'MangaSource',
};
const torrentRow = {
  ...base,
  id: 2,
  client: 'qbittorrent',
  clientRef: 'abc123',
  status: 'downloading',
  progress: 0.2,
  suwayomiSourceName: null,
};

function setup(rows: unknown[]): void {
  apiFetch.mockImplementation(async (url: string, init?: { method?: string }) => {
    if (url === '/api/downloads' && !init) {
      return { ok: true, json: async () => ({ downloads: rows }) };
    }
    return { ok: true, json: async () => ({}) };
  });
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <ActivityList />
    </QueryClientProvider>,
  );
}

describe('ActivityList suwayomi rows', () => {
  beforeEach(() => apiFetch.mockReset());

  it('encodes the client ref on cancel', async () => {
    setup([suwayomiRow]);
    fireEvent.click(await screen.findByTitle("Remove from Suwayomi's queue"));
    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith('/api/downloads/3%3A45', { method: 'DELETE' }),
    );
  });

  it('hides pause and resume, shows source label', async () => {
    setup([suwayomiRow]);
    expect(await screen.findByText('Suwayomi · MangaSource')).toBeTruthy();
    expect(screen.queryByTitle('Pause')).toBeNull();
    expect(screen.queryByTitle('Resume')).toBeNull();
    expect(screen.getByText('50%')).toBeTruthy();
  });

  it('keeps pause and the plain url for torrent rows', async () => {
    setup([torrentRow]);
    fireEvent.click(await screen.findByTitle('Pause'));
    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith('/api/downloads/abc123/pause', { method: 'POST' }),
    );
    expect(screen.queryByText(/Suwayomi/)).toBeNull();
  });
});
