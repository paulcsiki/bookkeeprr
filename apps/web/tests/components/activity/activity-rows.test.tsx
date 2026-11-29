/** @vitest-environment jsdom */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const apiFetch = vi.fn();
const nav = vi.hoisted(() => ({ search: '' }));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(nav.search),
}));
vi.mock('@/lib/api-fetch', () => ({ apiFetch: (...args: unknown[]) => apiFetch(...args) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

vi.mock('@/components/add/AddDialogProvider', () => ({
  useAddDialog: () => ({ isOpen: false, open: vi.fn(), close: vi.fn() }),
}));

import { ActivityList } from '@/app/(app)/activity/ActivityList';
import ActivityPage from '@/app/(app)/activity/page';

const base = {
  addedAt: '2026-11-01T00:00:00.000Z',
  completedAt: null,
  importedAt: null,
  error: null,
  errorKind: null,
  client: 'qbittorrent',
  suwayomiSourceName: null,
  release: {
    id: 1,
    title: 'Ch 45 [Group]',
    indexerGuid: 'g',
    indexerName: null,
    indexerKind: null,
  },
  series: { id: 7, title: 'Berserk', coverUrl: null, contentType: 'manga' },
};
const downloading = {
  ...base,
  id: 1,
  clientRef: 'abc',
  status: 'downloading',
  progress: 0.42,
  downloadSpeed: 2 * 1024 * 1024,
  eta: 600,
};
const failed = {
  ...base,
  id: 2,
  clientRef: 'def',
  status: 'failed',
  error: 'tracker said no\nsecond line',
  errorKind: 'client_failed',
};
const completed = {
  ...base,
  id: 3,
  clientRef: 'ghi',
  status: 'completed',
  completedAt: '2026-11-02T10:00:00.000Z',
};

function wrap(ui: React.ReactElement): React.ReactElement {
  return (
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {ui}
    </QueryClientProvider>
  );
}

function setup(
  rows: unknown[],
  ui: React.ReactElement = <ActivityList />,
  role: 'admin' | 'user' = 'admin',
): void {
  apiFetch.mockImplementation(async (url: string) =>
    url === '/api/auth/me'
      ? { ok: true, json: async () => ({ user: { role } }) }
      : { ok: true, json: async () => ({ downloads: rows }) },
  );
  render(wrap(ui));
}

describe('Activity card rows', () => {
  beforeEach(() => {
    apiFetch.mockReset();
    nav.search = '';
  });

  it('shows progress, speed and ETA for a downloading row', async () => {
    setup([downloading]);
    expect(await screen.findByText('42%')).toBeTruthy();
    expect(screen.getByText('2.0 MiB/s')).toBeTruthy();
    expect(screen.getByText('10 min')).toBeTruthy();
  });

  it('shows a relative time with an absolute title for a terminal row', async () => {
    setup([completed]);
    await screen.findByRole('link', { name: 'Berserk' });
    const t = document.querySelector('time');
    expect(t).not.toBeNull();
    expect(t?.getAttribute('title')).toBeTruthy();
    expect(t?.getAttribute('datetime')).toBe('2026-11-02T10:00:00.000Z');
  });

  it('shows the error inside details', async () => {
    setup([failed]);
    await screen.findByRole('link', { name: 'Berserk' });
    const details = document.querySelector('details');
    expect(details).not.toBeNull();
    expect((details as HTMLElement).textContent).toContain('second line');
    expect(
      within(details as HTMLElement).getByText(/tracker said no/, { selector: 'summary' }),
    ).toBeTruthy();
  });

  it('links the series title to the library page', async () => {
    setup([downloading]);
    const link = await screen.findByRole('link', { name: 'Berserk' });
    expect(link.getAttribute('href')).toBe('/library/7');
  });

  it('shows tab counts and a destructive Failed count', async () => {
    setup([downloading, failed, completed]);
    const tabs = (await screen.findAllByRole('tab')) as [
      HTMLElement,
      HTMLElement,
      HTMLElement,
      HTMLElement,
    ];
    expect(tabs.map((t) => t.textContent)).toEqual(['All3', 'Active1', 'Done1', 'Failed1']);
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    const failedCount = within(tabs[3]).getByText('1');
    expect(failedCount.className).toContain('text-destructive');
    expect(within(tabs[1]).getByText('1').className).not.toContain('text-destructive');
  });

  it('shows the idle state on the Active tab with no active rows', async () => {
    setup([failed]);
    fireEvent.click(await screen.findByRole('tab', { name: /Active/ }));
    expect(await screen.findByText('No active downloads')).toBeTruthy();
    expect(
      screen.getByText('Add a series or run an interactive search to queue a grab.'),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: /Add a series/i })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Discover/i }).getAttribute('href')).toBe('/discover');
  });

  it('wires tabs to a tabpanel with a roving tabIndex', async () => {
    setup([downloading, failed, completed]);
    const tabs = await screen.findAllByRole('tab');
    const panel = screen.getByRole('tabpanel');
    for (const t of tabs) expect(t.getAttribute('aria-controls')).toBe(panel.id);
    expect(tabs.map((t) => t.tabIndex)).toEqual([0, -1, -1, -1]);
    expect(panel.getAttribute('aria-labelledby')).toBe(tabs[0]!.id);
  });

  it('moves between tabs with the arrow, Home and End keys', async () => {
    setup([downloading, failed, completed]);
    const tabs = await screen.findAllByRole('tab');
    const selected = (): string | undefined =>
      screen.getAllByRole('tab').find((t) => t.getAttribute('aria-selected') === 'true')
        ?.textContent ?? undefined;
    tabs[0]!.focus();
    fireEvent.keyDown(tabs[0]!, { key: 'ArrowRight' });
    expect(selected()).toBe('Active1');
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: /Active/ }));
    expect(screen.getByRole('tab', { name: /Active/ }).tabIndex).toBe(0);
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
    expect(selected()).toBe('All3');
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
    expect(selected()).toBe('Failed1');
    fireEvent.keyDown(document.activeElement!, { key: 'Home' });
    expect(selected()).toBe('All3');
    fireEvent.keyDown(document.activeElement!, { key: 'End' });
    expect(selected()).toBe('Failed1');
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: /Failed/ }));
  });

  it('shows a muted one-liner on an empty Done or Failed tab', async () => {
    setup([downloading]);
    fireEvent.click(await screen.findByRole('tab', { name: /Done/ }));
    expect(screen.getByText('Nothing here yet.')).toBeTruthy();
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
    fireEvent.click(screen.getByRole('tab', { name: /Failed/ }));
    expect(screen.getByText('Nothing here yet.')).toBeTruthy();
  });

  it('still renders the speed strip on the page when downloads are active', async () => {
    setup([downloading], <ActivityPage />);
    await screen.findByRole('link', { name: 'Berserk' });
    expect(screen.getByRole('button', { name: /Pause all/ })).toBeTruthy();
  });

  it('scopes the subtitle counts and speed strip to ?series', async () => {
    nav.search = 'series=7';
    const other = {
      ...downloading,
      id: 9,
      clientRef: 'zzz',
      downloadSpeed: 3 * 1024 * 1024,
      series: { id: 9, title: 'Other', coverUrl: null, contentType: 'manga' },
    };
    setup(
      [downloading, other, { ...other, id: 11, clientRef: 'yyy', status: 'queued' }],
      <ActivityPage />,
    );
    await screen.findByRole('link', { name: 'Berserk' });
    expect(screen.getAllByText('1 active · 0 queued').length).toBeGreaterThan(0);
    expect(screen.getByText('↓ 2.0 MiB/s')).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith('/api/downloads?seriesId=7');
    expect(apiFetch).not.toHaveBeenCalledWith('/api/downloads');
  });

  it('keeps the global counts and speed without ?series', async () => {
    const other = {
      ...downloading,
      id: 9,
      clientRef: 'zzz',
      downloadSpeed: 3 * 1024 * 1024,
      series: { id: 9, title: 'Other', coverUrl: null, contentType: 'manga' },
    };
    setup([downloading, other], <ActivityPage />);
    await screen.findByRole('link', { name: 'Berserk' });
    expect(screen.getAllByText('2 active · 0 queued').length).toBeGreaterThan(0);
    expect(screen.getByText('↓ 5.0 MiB/s')).toBeTruthy();
  });

  it('offers Pause (not Resume) for an active, unpaused torrent', async () => {
    setup([{ ...downloading, paused: false }]);
    await screen.findByText('42%');
    expect(screen.getByRole('button', { name: 'Pause' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Resume' })).toBeNull();
    expect(screen.getByText('Downloading')).toBeTruthy();
  });

  it('shows a paused torrent as Paused with a Resume action', async () => {
    setup([{ ...downloading, paused: true, downloadSpeed: 0, eta: null }]);
    expect(await screen.findByText('Paused')).toBeTruthy();
    expect(screen.queryByText('Downloading')).toBeNull();
    expect(screen.getByRole('button', { name: 'Resume' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull();
  });

  it('resumes a paused torrent through the resume route', async () => {
    setup([{ ...downloading, paused: true }]);
    fireEvent.click(await screen.findByRole('button', { name: 'Resume' }));
    await vi.waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith('/api/downloads/abc/resume', { method: 'POST' }),
    );
  });

  it('hides every admin-only control from a member', async () => {
    setup([downloading, failed, completed], <ActivityPage />, 'user');
    await screen.findAllByRole('link', { name: 'Berserk' });
    await vi.waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/api/auth/me'));
    expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull();
    expect(screen.queryByTitle('Cancel')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Re-search' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Retry all failed/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Clear failed/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Pause all/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Clear history/ })).toBeNull();
  });

  it('shows the admin controls to an admin on the page', async () => {
    setup([downloading, failed], <ActivityPage />, 'admin');
    expect(await screen.findByRole('button', { name: 'Pause' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Re-search' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Retry all failed/ })).toBeTruthy();
  });

  it('never offers Clear on a completed row still waiting for its import', async () => {
    setup([completed]);
    await screen.findByRole('link', { name: 'Berserk' });
    expect(screen.queryByTitle(/clear from activity/)).toBeNull();
  });

  it('the empty state claims only what the page knows', async () => {
    setup([]);
    expect(await screen.findByText('All caught up')).toBeTruthy();
    expect(screen.getByText('Nothing is downloading and nothing has failed.')).toBeTruthy();
  });
});
