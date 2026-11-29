/** @vitest-environment jsdom */
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useSuwayomiSeriesRefresh } from '@/components/suwayomi/useSuwayomiSeriesRefresh';
import { SUWAYOMI_KEYS, seriesReleasesKey } from '@/components/suwayomi/api';
import { apiFetch } from '@/lib/api-fetch';

vi.mock('@/lib/api-fetch', () => ({ apiFetch: vi.fn() }));
const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));

const mockFetch = apiFetch as unknown as ReturnType<typeof vi.fn>;
const json = (b: unknown, status = 200): Response =>
  new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });

function Harness({ pollJobId }: { pollJobId?: number }): React.JSX.Element {
  const refreshSeries = useSuwayomiSeriesRefresh();
  return <button onClick={() => refreshSeries(5, { pollJobId })}>go</button>;
}

async function flush(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function keyCount(spy: ReturnType<typeof vi.spyOn>, key: readonly unknown[]): number {
  return (spy.mock.calls as [{ queryKey?: unknown }][]).filter(
    (c) => JSON.stringify(c[0]?.queryKey) === JSON.stringify(key),
  ).length;
}

describe('useSuwayomiSeriesRefresh', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });
  afterEach(() => vi.useRealTimers());

  function setup(pollJobId?: number): ReturnType<typeof vi.spyOn> {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const spy = vi.spyOn(qc, 'invalidateQueries');
    render(
      <QueryClientProvider client={qc}>
        <Harness pollJobId={pollJobId} />
      </QueryClientProvider>,
    );
    return spy;
  }

  it('refreshes the series link, link lists, releases and server props at once', () => {
    const spy = setup();
    fireEvent.click(screen.getByText('go'));
    expect(keyCount(spy, SUWAYOMI_KEYS.seriesLink(5))).toBe(1);
    expect(keyCount(spy, SUWAYOMI_KEYS.linksPrefix)).toBe(1);
    expect(keyCount(spy, seriesReleasesKey(5))).toBe(1);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('repeats the whole refresh once the poll completes (the poll may break the link)', async () => {
    let status = 'running';
    mockFetch.mockImplementation(async () => json({ id: 9, status, resultJson: null }));
    const spy = setup(9);
    fireEvent.click(screen.getByText('go'));
    await flush(2100);
    expect(refresh).toHaveBeenCalledTimes(1);
    status = 'completed';
    await flush(2100);
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(keyCount(spy, SUWAYOMI_KEYS.seriesLink(5))).toBe(2);
    expect(keyCount(spy, SUWAYOMI_KEYS.linksPrefix)).toBe(2);
    expect(keyCount(spy, seriesReleasesKey(5))).toBe(2);
  });
});
