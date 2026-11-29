/** @vitest-environment jsdom */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const apiFetch = vi.fn();
vi.mock('@/lib/api-fetch', () => ({ apiFetch: (...args: unknown[]) => apiFetch(...args) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

let params = new URLSearchParams();
vi.mock('next/navigation', () => ({
  useSearchParams: () => params,
  usePathname: () => '/activity',
}));
const openAdd = vi.fn();
vi.mock('@/components/add/AddDialogProvider', () => ({
  useAddDialog: () => ({ isOpen: false, open: openAdd, close: vi.fn() }),
}));

import { ActivityList } from '@/app/(app)/activity/ActivityList';

const mk = (id: number, seriesId: number, title: string, status: string) => ({
  id,
  client: 'qbittorrent',
  clientRef: `h${id}`,
  suwayomiSourceName: null,
  status,
  addedAt: '2026-11-01T00:00:00Z',
  completedAt: null,
  importedAt: null,
  error: null,
  release: { id, title: `Rel ${id}`, indexerGuid: 'g', indexerName: null, indexerKind: null },
  series: { id: seriesId, title },
});

function setup(rows: unknown[]) {
  apiFetch.mockImplementation(async () => ({ ok: true, json: async () => ({ downloads: rows }) }));
  const ui = (
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <ActivityList />
    </QueryClientProvider>
  );
  return render(ui);
}

describe('ActivityList series filter and imported rows', () => {
  beforeEach(() => {
    apiFetch.mockReset();
    openAdd.mockClear();
    params = new URLSearchParams();
  });

  it('filters rows by ?series', async () => {
    params = new URLSearchParams('series=7');
    setup([mk(1, 7, 'Berserk', 'downloading'), mk(2, 8, 'Vagabond', 'downloading')]);
    expect(await screen.findAllByTestId('activity-row')).toHaveLength(1);
    expect(screen.queryByText('Vagabond')).toBeNull();
    expect(screen.getByRole('link', { name: /Berserk - clear/ })).toBeTruthy();
  });

  it('normalises a zero-padded ?series before filtering rows', async () => {
    params = new URLSearchParams('series=007');
    setup([mk(1, 7, 'Berserk', 'downloading'), mk(2, 8, 'Vagabond', 'downloading')]);
    expect(await screen.findAllByTestId('activity-row')).toHaveLength(1);
    expect(screen.getByRole('link', { name: /Berserk - clear/ })).toBeTruthy();
    expect(screen.queryByText('Vagabond')).toBeNull();
  });

  it('asks the server for the series so rows past the global cap still show', async () => {
    params = new URLSearchParams('series=7');
    setup([mk(1, 7, 'Berserk', 'downloading')]);
    await screen.findAllByTestId('activity-row');
    expect(apiFetch).toHaveBeenCalledWith('/api/downloads?seriesId=7');
  });

  it('without ?series it lists everything', async () => {
    setup([mk(1, 7, 'Berserk', 'downloading')]);
    await screen.findAllByTestId('activity-row');
    expect(apiFetch).toHaveBeenCalledWith('/api/downloads');
  });

  it('chip clears the filter', async () => {
    params = new URLSearchParams('series=7');
    setup([mk(1, 7, 'Berserk', 'downloading')]);
    const chip = await screen.findByRole('link', { name: /Berserk - clear/ });
    expect(chip.getAttribute('href')).toBe('/activity');
  });

  it('falls back to a generic chip label when no row matches', async () => {
    params = new URLSearchParams('series=99');
    setup([mk(1, 7, 'Berserk', 'downloading')]);
    expect(await screen.findByRole('link', { name: /This series - clear/ })).toBeTruthy();
    expect(screen.getByText('No downloads for this series')).toBeTruthy();
  });

  it('imported rows show under Done with Imported badge and not under Active', async () => {
    setup([mk(1, 7, 'Berserk', 'imported'), mk(2, 8, 'Vagabond', 'downloading')]);
    await screen.findAllByTestId('activity-row');
    fireEvent.click(screen.getByRole('tab', { name: /Active/ }));
    expect(screen.queryByText('Imported')).toBeNull();
    expect(screen.getAllByTestId('activity-row')).toHaveLength(1);
    fireEvent.click(screen.getByRole('tab', { name: /Done/ }));
    const rows = screen.getAllByTestId('activity-row');
    expect(rows).toHaveLength(1);
    const badge = within(rows[0]!).getByText('Imported');
    // solid ok badge with the status ink pairing (never text-background)
    expect(badge.className).toContain('bg-ok');
    expect(badge.className).toContain('text-[var(--color-status-foreground)]');
    expect(badge.className).not.toContain('text-background');
    fireEvent.click(screen.getByRole('tab', { name: /All/ }));
    expect(screen.getAllByTestId('activity-row')).toHaveLength(2);
  });

  it('empty state Add a series opens the add dialog', async () => {
    setup([mk(1, 7, 'Berserk', 'completed')]);
    fireEvent.click(await screen.findByRole('tab', { name: /Active/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Add a series' }));
    expect(openAdd).toHaveBeenCalled();
  });
});
