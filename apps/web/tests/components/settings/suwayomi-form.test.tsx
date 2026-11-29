/** @vitest-environment jsdom */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SuwayomiForm } from '@/app/(app)/settings/suwayomi/SuwayomiForm';
import { PreferredSourcesPicker } from '@/app/(app)/settings/suwayomi/PreferredSourcesPicker';

import type { SuwayomiSettings } from '@/components/suwayomi/api';

const apiFetch = vi.fn();
vi.mock('@/lib/api-fetch', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

const SOURCES = [
  { id: '0', displayName: 'Local source', lang: 'localsourcelang', isNsfw: false },
  { id: '1', displayName: 'Alpha', lang: 'en', isNsfw: false },
  { id: '2', displayName: 'Beta', lang: 'ja', isNsfw: true },
];

const INITIAL: SuwayomiSettings = {
  enabled: true,
  baseUrl: 'http://suwayomi:4567',
  authMode: 'basic',
  username: 'me',
  password: '****',
  preferredSources: [
    { id: '1', name: 'Alpha' },
    { id: '2', name: 'Beta' },
  ],
  maxEnqueuePerSeriesPerCycle: 5,
  maxConcurrentDownloads: 3,
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function setup(
  initial = INITIAL,
  testBody: unknown = { ok: true, version: 'v2.4.2366', sourceCount: 12, downloadAsCbz: true },
) {
  apiFetch.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === '/api/settings/suwayomi/sources') return json({ sources: SOURCES });
    if (url.startsWith('/api/suwayomi/links')) return json({ links: [] });
    if (url === '/api/settings/suwayomi/test') return json(testBody);
    if (url === '/api/settings/suwayomi' && init?.method === 'PUT') return json({ ok: true });
    return json({});
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <SuwayomiForm initial={initial} />
    </QueryClientProvider>,
  );
}

describe('SuwayomiForm', () => {
  beforeEach(() => vi.clearAllMocks());

  it('shows a stored password as Saved on the server and never pre-fills it', () => {
    setup();
    expect(screen.getByText('Saved on the server')).toBeTruthy();
    expect(screen.queryByLabelText('Password')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Replace Password' }));
    const pw = screen.getByLabelText('Password') as HTMLInputElement;
    expect(pw.value).toBe('');
    expect(pw.placeholder).toBe('New password');
  });

  it('hides username and password for the None auth mode', () => {
    setup({ ...INITIAL, authMode: 'none', password: '' });
    expect(screen.queryByLabelText('Username')).toBeNull();
    expect(screen.queryByLabelText('Password')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Replace Password' })).toBeNull();
  });

  it('shows version and source count after Test connection, omitting a blank password', async () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    await screen.findByText(/Connected: Suwayomi/);
    expect(screen.getByText('v2.4.2366')).toBeTruthy();
    expect(screen.getByText('12')).toBeTruthy();
    const call = apiFetch.mock.calls.find((c) => c[0] === '/api/settings/suwayomi/test')!;
    const body = JSON.parse((call[1] as RequestInit).body as string);
    expect(body.baseUrl).toBe('http://suwayomi:4567');
    expect('password' in body).toBe(false);
  });

  it('checks the connection on mount and shows the version in the header status', async () => {
    setup();
    await waitFor(() =>
      expect(document.querySelector('[role="status"][data-state="ok"]')?.textContent).toContain(
        'v2.4.2366 · 12 sources',
      ),
    );
  });

  it('does not check the connection while disabled', async () => {
    setup({ ...INITIAL, enabled: false });
    await new Promise((r) => setTimeout(r, 20));
    expect(apiFetch.mock.calls.some((c) => c[0] === '/api/settings/suwayomi/test')).toBe(false);
    expect(document.querySelector('[role="status"][data-state="off"]')).toBeTruthy();
  });

  it('keeps every setting editable while turned off', async () => {
    setup({ ...INITIAL, enabled: false });
    expect(screen.getByText(/not used until you turn it on/i)).toBeTruthy();
    expect(screen.getByLabelText('Chapters queued per series each cycle')).toBeTruthy();
    expect(screen.getByLabelText('Concurrent Suwayomi downloads')).toBeTruthy();
    // Sources load from the saved connection even though it is off.
    await screen.findByText('Alpha');
    expect(screen.queryByText(/Save an enabled connection/)).toBeNull();
  });

  it('links to the series links review page', () => {
    setup();
    expect(screen.getByRole('link', { name: /Review links/ }).getAttribute('href')).toBe(
      '/settings/suwayomi/links',
    );
  });

  it('shows the CBZ warning', async () => {
    setup(INITIAL, {
      ok: true,
      version: 'v2.4.2366',
      sourceCount: 3,
      downloadAsCbz: false,
      warning: 'enable-download-as-cbz',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    await screen.findByText(/Download as CBZ/);
  });

  it('sends the reordered preferredSources on Save', async () => {
    setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Move Beta up' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() =>
      expect(
        apiFetch.mock.calls.some((c) => (c[1] as RequestInit | undefined)?.method === 'PUT'),
      ).toBe(true),
    );
    const call = apiFetch.mock.calls.find(
      (c) => (c[1] as RequestInit | undefined)?.method === 'PUT',
    )!;
    const body = JSON.parse((call[1] as RequestInit).body as string);
    expect(body.preferredSources.map((s: { id: string }) => s.id)).toEqual(['2', '1']);
  });

  it('shows the origin-change hint when the URL origin changes with a blank password', () => {
    setup();
    expect(screen.queryByText('A new server address needs the password again')).toBeNull();
    fireEvent.change(screen.getByLabelText('Server URL'), {
      target: { value: 'http://other:4567' },
    });
    expect(screen.getByText('A new server address needs the password again')).toBeTruthy();
  });
});

describe('PreferredSourcesPicker', () => {
  it('never renders the Local source (id 0)', () => {
    render(
      <PreferredSourcesPicker
        value={[{ id: '0', name: 'Local source' }]}
        sources={SOURCES}
        onChange={() => {}}
      />,
    );
    expect(screen.queryByText('Local source')).toBeNull();
    expect(screen.getByText('Alpha')).toBeTruthy();
  });
});

describe('SuwayomiForm fixes', () => {
  beforeEach(() => vi.clearAllMocks());

  it('keeps hasPassword after saving in None mode, so the password still reads as stored', async () => {
    setup();
    fireEvent.click(screen.getByRole('radio', { name: 'None' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() =>
      expect(
        apiFetch.mock.calls.some((c) => (c[1] as RequestInit | undefined)?.method === 'PUT'),
      ).toBe(true),
    );
    await waitFor(() => expect(screen.queryByText('Saved on the server')).toBeNull());
    fireEvent.click(screen.getByRole('radio', { name: 'Basic auth' }));
    expect(screen.getByText('Saved on the server')).toBeTruthy();
  });

  it('ignores a cleared numeric limit and blocks Save with an error for a fractional one', () => {
    setup();
    const input = screen.getByLabelText('Concurrent Suwayomi downloads') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '' } });
    expect(input.value).toBe('3');
    fireEvent.change(input, { target: { value: '2.5' } });
    expect(screen.getByText('Limits must be whole numbers in range')).toBeTruthy();
    const save = screen.getByRole('button', { name: 'Save changes' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(input, { target: { value: '51' } });
    expect(input.value).toBe('50');
    fireEvent.change(input, { target: { value: '7' } });
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    return waitFor(() => {
      const call = apiFetch.mock.calls.find(
        (c) => (c[1] as RequestInit | undefined)?.method === 'PUT',
      )!;
      expect(JSON.parse((call[1] as RequestInit).body as string).maxConcurrentDownloads).toBe(7);
    });
  });
});

describe('SuwayomiForm sources refresh', () => {
  beforeEach(() => vi.clearAllMocks());

  it('Refresh sources asks Suwayomi again and shows newly installed sources', async () => {
    let installed = SOURCES;
    setup();
    apiFetch.mockImplementation(async (url: string) => {
      if (url === '/api/settings/suwayomi/sources') return json({ sources: installed });
      if (url.startsWith('/api/suwayomi/links')) return json({ links: [] });
      return json({});
    });
    await screen.findByLabelText('Use Alpha');
    expect(screen.queryByLabelText('Use Gamma')).toBeNull();

    installed = [...SOURCES, { id: '3', displayName: 'Gamma', lang: 'en', isNsfw: false }];
    fireEvent.click(screen.getByRole('button', { name: 'Refresh sources' }));

    await screen.findByLabelText('Use Gamma');
    const calls = apiFetch.mock.calls.filter(([u]) => u === '/api/settings/suwayomi/sources');
    expect(calls.length).toBe(2);
  });

  it('offers Refresh sources when loading the sources failed', async () => {
    apiFetch.mockImplementation(async (url: string) => {
      if (url === '/api/settings/suwayomi/sources')
        return json({ error: 'Suwayomi unreachable' }, 502);
      if (url.startsWith('/api/suwayomi/links')) return json({ links: [] });
      return json({});
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <SuwayomiForm initial={INITIAL} />
      </QueryClientProvider>,
    );
    await screen.findByText('Suwayomi unreachable');
    expect(screen.getByRole('button', { name: 'Refresh sources' })).toBeTruthy();
  });
});

describe('PreferredSourcesPicker layout', () => {
  it('is a positioned container so hidden form inputs cannot stretch the page', () => {
    const { container } = render(
      <PreferredSourcesPicker value={[]} sources={SOURCES} onChange={() => {}} />,
    );
    expect(container.querySelector('ul')?.className).toContain('relative');
  });
});
