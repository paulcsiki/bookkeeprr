/** @vitest-environment jsdom */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SuwayomiForm } from '@/app/(app)/settings/suwayomi/SuwayomiForm';
import type { SuwayomiSettings } from '@/components/suwayomi/api';

const apiFetch = vi.fn();
vi.mock('@/lib/api-fetch', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));
const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

const INITIAL: SuwayomiSettings = {
  enabled: true,
  baseUrl: 'http://suwayomi:4567',
  authMode: 'basic',
  username: 'me',
  password: '****',
  preferredSources: [],
  maxEnqueuePerSeriesPerCycle: 5,
  maxConcurrentDownloads: 3,
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

describe('SuwayomiForm save race', () => {
  beforeEach(() => vi.clearAllMocks());

  it('edits made while a save is in flight stay dirty and keep a newly typed password', async () => {
    let release: () => void = () => undefined;
    let putStarted = false;
    apiFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/settings/suwayomi/sources') return json({ sources: [] });
      if (url.startsWith('/api/suwayomi/links')) return json({ links: [] });
      if (url === '/api/settings/suwayomi' && init?.method === 'PUT') {
        putStarted = true;
        await new Promise<void>((r) => {
          release = r;
        });
        return json({ ok: true });
      }
      return json({});
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <SuwayomiForm initial={INITIAL} />
      </QueryClientProvider>,
    );
    const url = screen.getByLabelText('Server URL') as HTMLInputElement;
    fireEvent.click(screen.getByRole('button', { name: 'Replace Password' }));
    const pw = screen.getByLabelText('Password') as HTMLInputElement;
    fireEvent.change(url, { target: { value: 'http://a:1' } });
    fireEvent.change(pw, { target: { value: 'pw-a' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(putStarted).toBe(true));
    fireEvent.change(url, { target: { value: 'http://b:2' } });
    fireEvent.change(pw, { target: { value: 'pw-b' } });
    release();
    await waitFor(() =>
      expect(
        (screen.getByRole('button', { name: 'Save changes' }) as HTMLButtonElement).disabled,
      ).toBe(false),
    );
    expect(pw.value).toBe('pw-b');
    const ev = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
  });

  async function saveWith(putStatus: number): Promise<void> {
    apiFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/settings/suwayomi/sources') return json({ sources: [] });
      if (url.startsWith('/api/suwayomi/links')) return json({ links: [] });
      if (url === '/api/settings/suwayomi' && init?.method === 'PUT')
        return json(putStatus === 200 ? { ok: true } : { error: 'nope' }, putStatus);
      return json({});
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <SuwayomiForm initial={INITIAL} />
      </QueryClientProvider>,
    );
    fireEvent.change(screen.getByLabelText('Server URL'), { target: { value: 'http://a:1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() =>
      expect(
        apiFetch.mock.calls.some((c) => (c[1] as RequestInit | undefined)?.method === 'PUT'),
      ).toBe(true),
    );
    await new Promise((r) => setTimeout(r, 50));
  }

  it('refreshes server-rendered gates (router.refresh) after a successful save', async () => {
    await saveWith(200);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('does not refresh the router when the save fails', async () => {
    await saveWith(400);
    expect(refresh).not.toHaveBeenCalled();
  });

  describe('connection test results', () => {
    // Every test call (the header's automatic check and each Test click) parks here.
    let pending: ((r: Response) => void)[] = [];
    const finishTest = (r: Response): void => pending[pending.length - 1]!(r);
    function mountWithTest(): void {
      pending = [];
      apiFetch.mockImplementation(async (url: string) => {
        if (url === '/api/settings/suwayomi/sources') return json({ sources: [] });
        if (url.startsWith('/api/suwayomi/links')) return json({ links: [] });
        if (url === '/api/settings/suwayomi/test')
          return new Promise<Response>((r) => {
            pending.push(r);
          });
        return json({});
      });
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <QueryClientProvider client={qc}>
          <SuwayomiForm initial={INITIAL} />
        </QueryClientProvider>,
      );
    }
    const OK = { ok: true, version: 'v2.4', sourceCount: 3, downloadAsCbz: true };

    it('a response for settings that were since edited is discarded', async () => {
      mountWithTest();
      fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));
      await waitFor(() => expect(pending.length).toBe(2));
      fireEvent.change(screen.getByLabelText('Server URL'), { target: { value: 'http://b:2' } });
      finishTest(json(OK));
      await new Promise((r) => setTimeout(r, 50));
      expect(screen.queryByText(/Connected: Suwayomi/)).toBeNull();
      expect(document.querySelector('[role="status"][data-state="ok"]')).toBeNull();
    });

    it('editing a connection field after a result clears it', async () => {
      mountWithTest();
      fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));
      await waitFor(() => expect(pending.length).toBe(2));
      finishTest(json(OK));
      expect(await screen.findByText(/Connected: Suwayomi/)).toBeTruthy();
      fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'someone' } });
      expect(screen.queryByText(/Connected: Suwayomi/)).toBeNull();
    });
  });

  it('after a save that queued a proposal pass, refreshes the link caches once it completes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let jobStatus = 'running';
      apiFetch.mockImplementation(async (url: string, init?: RequestInit) => {
        if (url === '/api/settings/suwayomi/sources') return json({ sources: [] });
        if (url.startsWith('/api/suwayomi/links')) return json({ links: [] });
        if (url === '/api/settings/suwayomi' && init?.method === 'PUT')
          return json({ ok: true, proposeJobId: 12 });
        if (url === '/api/jobs/12') return json({ id: 12, status: jobStatus, resultJson: null });
        return json({});
      });
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const spy = vi.spyOn(qc, 'invalidateQueries');
      render(
        <QueryClientProvider client={qc}>
          <SuwayomiForm initial={INITIAL} />
        </QueryClientProvider>,
      );
      fireEvent.change(screen.getByLabelText('Server URL'), { target: { value: 'http://a:1' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
      const keys = (): string[] =>
        (spy.mock.calls as [{ queryKey?: unknown[] }][]).map((c) => String(c[0]?.queryKey?.[0]));
      await waitFor(() => expect(refresh).toHaveBeenCalled());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2100);
      });
      expect(keys()).not.toContain('suwayomi-links');
      jobStatus = 'completed';
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2100);
      });
      expect(keys()).toContain('suwayomi-links');
      expect(keys()).toContain('suwayomi-series-link');
    } finally {
      vi.useRealTimers();
    }
  });
});
