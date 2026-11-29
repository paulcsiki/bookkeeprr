/** @vitest-environment jsdom */
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const apiFetch = vi.fn();
vi.mock('@/lib/api-fetch', () => ({ apiFetch: (...args: unknown[]) => apiFetch(...args) }));
const toastMock = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  message: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: toastMock }));

vi.mock('@/components/add/AddDialogProvider', () => ({
  useAddDialog: () => ({ isOpen: false, open: vi.fn(), close: vi.fn() }),
}));

import { ActivityList } from '@/app/(app)/activity/ActivityList';
import { FailureGroups } from '@/app/(app)/activity/FailureGroups';
import { FailureBanner } from '@/app/(app)/activity/FailureBanner';
import type { ActivityRow } from '@/app/(app)/activity/ActivityRowCard';

const DISMISS_KEY = 'bookkeeprr.activity.failBannerDismissed';

function mk(id: number, over: Partial<ActivityRow> = {}): ActivityRow {
  return {
    id,
    client: 'qbittorrent',
    clientRef: `hash${id}`,
    suwayomiSourceName: null,
    status: 'failed',
    addedAt: '2026-11-01T00:00:00.000Z',
    completedAt: null,
    importedAt: null,
    error: null,
    errorKind: null,
    release: { id, title: `Rel ${id}`, indexerGuid: 'g', indexerName: null, indexerKind: null },
    series: { id: 7, title: 'Berserk', coverUrl: null, contentType: 'manga' },
    ...over,
  };
}

function wrap(ui: React.ReactElement): React.ReactElement {
  return (
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {ui}
    </QueryClientProvider>
  );
}

function setupList(rows: ActivityRow[], post?: (url: string) => unknown): void {
  apiFetch.mockImplementation(async (url: string, init?: { method?: string }) => {
    if (init?.method === 'POST' && post) return post(url);
    if (url === '/api/downloads/counts')
      return { ok: true, json: async () => ({ active: 0, failed: rows.length, failedRecent: 0 }) };
    return { ok: true, json: async () => ({ downloads: rows }) };
  });
  render(wrap(<ActivityList />));
}

beforeEach(() => {
  apiFetch.mockReset();
  Object.values(toastMock).forEach((m) => m.mockReset());
  window.localStorage.clear();
});
afterEach(() => vi.restoreAllMocks());

describe('FailureGroups', () => {
  const rows = [
    mk(1, { errorKind: 'missing' }),
    mk(2, { errorKind: 'stalled' }),
    mk(3, { errorKind: null, error: 'stalled-30m' }),
    mk(4, { errorKind: 'health_rejected' }),
    mk(5, { errorKind: 'client_failed' }),
  ];

  it('groups in fixed order with counts, falling back to failureKind', () => {
    render(wrap(<FailureGroups rows={rows} onRetryKind={vi.fn()} />));
    const sections = screen.getAllByRole('region');
    const labels = sections.map((s) => within(s).getByTestId('failure-group-label').textContent);
    expect(labels).toEqual([
      'Stalled',
      'Health check rejected',
      'Missing from client',
      'Client error',
    ]);
    expect(within(sections[0]!).getByTestId('failure-group-count').textContent).toBe('2');
    expect(within(sections[1]!).getByTestId('failure-group-count').textContent).toBe('1');
    expect(
      screen.getByText(
        'Transfer stayed at zero for the stall window. A re-search usually finds a healthier release.',
      ),
    ).toBeTruthy();
  });

  it('Retry all Stalled calls onRetryKind with the kind', () => {
    const onRetryKind = vi.fn();
    render(wrap(<FailureGroups rows={rows} onRetryKind={onRetryKind} />));
    fireEvent.click(screen.getByRole('button', { name: 'Retry all Stalled' }));
    expect(onRetryKind).toHaveBeenCalledWith('stalled');
  });

  it('shows a short visible label and disables Retry all while a retry is pending', () => {
    render(wrap(<FailureGroups rows={rows} onRetryKind={vi.fn()} retryPending />));
    const btn = screen.getByRole('button', { name: 'Retry all Stalled' }) as HTMLButtonElement;
    expect(btn.textContent).toBe('Retry all');
    expect(btn.disabled).toBe(true);
  });
});

describe('Retry in the list', () => {
  it('Retry all Stalled posts retry-failed with the kind', async () => {
    setupList([mk(1, { errorKind: 'stalled' })], () => ({
      ok: true,
      status: 200,
      json: async () => ({ retried: 1, searches: 1 }),
    }));
    fireEvent.click(await screen.findByRole('tab', { name: /Failed/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Retry all Stalled' }));
    await waitFor(() => {
      const call = apiFetch.mock.calls.find((c) => c[0] === '/api/downloads/retry-failed');
      expect(call).toBeTruthy();
      expect(JSON.parse((call![1] as { body: string }).body)).toEqual({ kind: 'stalled' });
    });
  });

  it('per-row button posts the encoded hash and toasts the series', async () => {
    setupList([mk(1, { clientRef: 'suwayomi:12', errorKind: 'stalled' })], () => ({
      ok: true,
      status: 200,
      json: async () => ({ queued: true, rejected: false }),
    }));
    fireEvent.click(await screen.findByRole('tab', { name: /Failed/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Re-search' }));
    await waitFor(() =>
      expect(apiFetch.mock.calls.some((c) => c[0] === '/api/downloads/suwayomi%3A12/retry')).toBe(
        true,
      ),
    );
    await waitFor(() =>
      expect(toastMock.success).toHaveBeenCalledWith('Re-search queued for Berserk'),
    );
  });

  it('toasts when not monitored', async () => {
    setupList([mk(1, { errorKind: 'stalled' })], () => ({
      ok: true,
      status: 200,
      json: async () => ({ queued: false, rejected: false }),
    }));
    fireEvent.click(await screen.findByRole('tab', { name: /Failed/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Re-search' }));
    await waitFor(() =>
      expect(toastMock.success).toHaveBeenCalledWith(
        'Berserk was retried, not monitored so no search was queued',
      ),
    );
  });

  it('409 toasts Already retried without error styling', async () => {
    setupList([mk(1, { errorKind: 'stalled' })], () => ({
      ok: false,
      status: 409,
      json: async () => ({ error: 'not failed' }),
    }));
    fireEvent.click(await screen.findByRole('tab', { name: /Failed/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Re-search' }));
    await waitFor(() => expect(toastMock.info).toHaveBeenCalledWith('Already retried'));
    expect(toastMock.error).not.toHaveBeenCalled();
  });

  it('403 shows a permission toast', async () => {
    setupList([mk(1, { errorKind: 'stalled' })], () => ({
      ok: false,
      status: 403,
      json: async () => ({ error: 'forbidden' }),
    }));
    fireEvent.click(await screen.findByRole('tab', { name: /Failed/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Re-search' }));
    await waitFor(() =>
      expect(toastMock.error).toHaveBeenCalledWith(expect.stringMatching(/permission/i)),
    );
  });
});

describe('Retry error paths', () => {
  const listGets = (): number =>
    apiFetch.mock.calls.filter((c) => c[0] === '/api/downloads' && !c[1]).length;

  async function openFailed(): Promise<void> {
    fireEvent.click(await screen.findByRole('tab', { name: /Failed/ }));
  }

  for (const which of ['retryOne', 'retryAll'] as const) {
    const trigger = async (): Promise<void> => {
      await openFailed();
      if (which === 'retryOne')
        fireEvent.click(await screen.findByRole('button', { name: 'Re-search' }));
      else fireEvent.click(await screen.findByRole('button', { name: 'Retry all Stalled' }));
    };

    it(`${which}: 409 toasts Already retried and refetches downloads`, async () => {
      setupList([mk(1, { errorKind: 'stalled' })], () => ({
        ok: false,
        status: 409,
        json: async () => ({ error: 'not failed' }),
      }));
      await screen.findByRole('tab', { name: /Failed/ });
      const before = listGets();
      await trigger();
      await waitFor(() => expect(toastMock.info).toHaveBeenCalledWith('Already retried'));
      expect(toastMock.error).not.toHaveBeenCalled();
      await waitFor(() => expect(listGets()).toBeGreaterThan(before));
    });

    it(`${which}: 403 shows a permission toast`, async () => {
      setupList([mk(1, { errorKind: 'stalled' })], () => ({
        ok: false,
        status: 403,
        json: async () => ({ error: 'forbidden' }),
      }));
      await trigger();
      await waitFor(() =>
        expect(toastMock.error).toHaveBeenCalledWith(
          'You do not have permission to retry downloads',
        ),
      );
      expect(toastMock.info).not.toHaveBeenCalled();
    });
  }

  it('Re-search with no hash yet toasts instead of posting', async () => {
    setupList([mk(1, { errorKind: 'stalled', clientRef: '' })], () => {
      throw new Error('should not post');
    });
    await openFailed();
    fireEvent.click(await screen.findByRole('button', { name: 'Re-search' }));
    expect(toastMock.error).toHaveBeenCalledWith('No torrent hash yet - try again in a moment');
    expect(
      apiFetch.mock.calls.some((c) => (c[1] as { method?: string } | undefined)?.method === 'POST'),
    ).toBe(false);
  });
});

describe('FailureBanner', () => {
  const rows = [
    ...[1, 2, 3, 4, 5].map((i) => mk(i, { errorKind: 'stalled' })),
    mk(6, { errorKind: 'health_rejected' }),
    mk(7, { errorKind: 'missing' }),
  ];

  it('renders the summary copy', () => {
    render(<FailureBanner rows={rows} />);
    expect(
      screen.getByText(
        '7 failed downloads: 5 stalled, 1 health check rejected, 1 missing. Stalls usually resolve with a re-search.',
      ),
    ).toBeTruthy();
  });

  it('omits zero parts and uses singular for one', () => {
    render(<FailureBanner rows={[mk(1, { errorKind: 'missing' })]} />);
    expect(
      screen.getByText('1 failed download: 1 missing. Stalls usually resolve with a re-search.'),
    ).toBeTruthy();
  });

  it('dismiss hides it; a changed failed count shows it again', () => {
    const { unmount } = render(<FailureBanner rows={rows} />);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText(/failed downloads/)).toBeNull();
    expect(window.localStorage.getItem(DISMISS_KEY)).toBe('7');
    unmount();
    render(<FailureBanner rows={rows} />);
    expect(screen.queryByText(/failed downloads/)).toBeNull();
    unmount();
    render(<FailureBanner rows={[...rows, mk(8, { errorKind: 'stalled' })]} />);
    expect(screen.getByText(/8 failed downloads/)).toBeTruthy();
  });

  it('still renders when localStorage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    render(<FailureBanner rows={rows} />);
    expect(screen.getByText(/7 failed downloads/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText(/7 failed downloads/)).toBeNull();
  });

  it('renders nothing with no failures', () => {
    const { container } = render(<FailureBanner rows={[]} />);
    expect(container.textContent).toBe('');
  });
});
