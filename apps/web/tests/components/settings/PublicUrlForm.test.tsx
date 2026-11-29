/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PublicUrlForm } from '@/app/(app)/settings/auth/PublicUrlForm';

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api-fetch', () => ({ apiFetch }));
// The save bar's unsaved-changes guard uses the App Router.
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function route(opts: { url?: string | null; put?: () => Response } = {}): void {
  apiFetch.mockImplementation(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    if (url === '/api/settings/public-url' && method === 'GET') {
      return json({ url: opts.url ?? null, effective: 'http://detected.local' });
    }
    if (url === '/api/settings/public-url' && method === 'PUT') {
      return (opts.put ?? (() => json({ url: null, effective: 'http://detected.local' })))();
    }
    throw new Error(`unexpected fetch ${method} ${url}`);
  });
}

function puts(): string[] {
  return apiFetch.mock.calls
    .filter((c) => (c[1] as RequestInit | undefined)?.method === 'PUT')
    .map((c) => (c[1] as RequestInit).body as string);
}

function renderForm(): QueryClient {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <PublicUrlForm />
    </QueryClientProvider>,
  );
  return qc;
}

describe('PublicUrlForm', () => {
  beforeEach(() => {
    apiFetch.mockReset();
  });
  afterEach(() => cleanup());

  it('shows the detected origin when url is null', async () => {
    route();
    renderForm();
    expect(await screen.findByText('http://detected.local')).toBeTruthy();
    expect(screen.getByText('Server address')).toBeTruthy();
    expect(
      screen.getByText(
        'The address AI agents use to reach bookkeeprr. Leave empty to detect it from your reverse proxy.',
      ),
    ).toBeTruthy();
  });

  it('saves the trimmed value and invalidates setup-info', async () => {
    route({ put: () => json({ url: 'https://b.example', effective: 'https://b.example' }) });
    const qc = renderForm();
    const spy = vi.spyOn(qc, 'invalidateQueries');
    const input = await screen.findByPlaceholderText('https://books.example.com');
    fireEvent.change(input, { target: { value: '  https://b.example  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(puts()).toEqual([JSON.stringify({ url: 'https://b.example' })]));
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: ['mcp', 'setup-info'] }));
  });

  it('shows the 422 message', async () => {
    route({ put: () => json({ error: 'invalid body' }, 422) });
    renderForm();
    const input = await screen.findByPlaceholderText('https://books.example.com');
    fireEvent.change(input, { target: { value: 'https://b.example/x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(
      await screen.findByText('Use an address like https://books.example.com (no path).'),
    ).toBeTruthy();
  });

  it('clears the 422 message when the input changes', async () => {
    route({ put: () => json({ error: 'invalid body' }, 422) });
    renderForm();
    const input = await screen.findByPlaceholderText('https://books.example.com');
    fireEvent.change(input, { target: { value: 'https://b.example/x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByRole('alert');
    fireEvent.change(input, { target: { value: 'https://b.example' } });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('clear PUTs null', async () => {
    route({ url: 'https://b.example' });
    renderForm();
    await screen.findByDisplayValue('https://b.example');
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(puts()).toEqual([JSON.stringify({ url: null })]));
  });
});
