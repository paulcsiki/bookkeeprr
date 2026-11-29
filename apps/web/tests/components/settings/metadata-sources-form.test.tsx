/** @vitest-environment jsdom */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MetadataSourcesForm } from '@/app/(app)/settings/metadata/MetadataSourcesForm';

const apiFetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
vi.mock('@/lib/api-fetch', () => ({
  apiFetch: (url: string, init?: RequestInit) => apiFetch(url, init),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

const PROVIDERS = {
  anilist: true,
  mal: true,
  mangadex: true,
  comicvine: true,
  openlibrary: true,
  audnex: true,
  novelupdates: true,
};

function initial(over: Partial<Parameters<typeof MetadataSourcesForm>[0]['initial']> = {}) {
  return {
    providers: PROVIDERS,
    stored: { comicvine: false, googlebooks: true, mal: false, nyt: false },
    flaresolverrUrl: '',
    trending: 'anilist' as const,
    ...over,
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function calls(): { url: string; method?: string; body: unknown }[] {
  return apiFetch.mock.calls.map(([url, init]) => ({
    url,
    method: init?.method,
    body: init?.body ? JSON.parse(init.body as string) : undefined,
  }));
}

describe('MetadataSourcesForm', () => {
  beforeEach(() => {
    apiFetch.mockReset();
    apiFetch.mockImplementation(async () => json({ ok: true }));
    toast.success.mockReset();
    toast.error.mockReset();
  });

  it('shows no save bar until something changes', () => {
    render(<MetadataSourcesForm initial={initial()} />);
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
  });

  it('counts enabled providers that are missing their key', () => {
    render(<MetadataSourcesForm initial={initial()} />);
    // MAL, ComicVine and NovelUpdates (no FlareSolverr) are on without their key/URL.
    expect(screen.getByText('3 need attention')).toBeTruthy();
  });

  it('only sends the changed sources, each to its own endpoint', async () => {
    render(<MetadataSourcesForm initial={initial()} />);
    fireEvent.click(screen.getByRole('switch', { name: 'Use AniList' }));
    fireEvent.change(screen.getByLabelText('API key', { selector: '#comicvine-api-key' }), {
      target: { value: 'cv-key' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Saved'));
    expect(calls()).toEqual([
      {
        url: '/api/settings/search-providers',
        method: 'PUT',
        body: { ...PROVIDERS, anilist: false },
      },
      { url: '/api/settings/comicvine', method: 'PUT', body: { apiKey: 'cv-key' } },
    ]);
    // Saved: the key folds to "Saved on the server" and the bar goes away.
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Replace API key' })).toHaveLength(2);
    expect(document.getElementById('comicvine')!.textContent).toContain('Saved on the server');
  });

  it('keeps the failed edit in the draft and stops at the first failure', async () => {
    apiFetch.mockImplementation(async (url: string) =>
      url === '/api/settings/flaresolverr' ? json({ error: 'bad url' }, 400) : json({ ok: true }),
    );
    render(
      <MetadataSourcesForm
        initial={initial({
          stored: { comicvine: false, googlebooks: false, mal: true, nyt: false },
        })}
      />,
    );
    fireEvent.change(screen.getByLabelText('URL'), { target: { value: 'nope' } });
    fireEvent.click(screen.getByRole('radio', { name: /MyAnimeList popularity/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('FlareSolverr: bad url'));
    expect(calls().map((c) => c.url)).toEqual(['/api/settings/flaresolverr']);
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeTruthy();
  });

  it('disables the MyAnimeList trending option until a Client ID is stored', () => {
    render(<MetadataSourcesForm initial={initial()} />);
    expect(
      (screen.getByRole('radio', { name: /MyAnimeList popularity/ }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('tests MyAnimeList with the typed Client ID and reflects it in the status', async () => {
    render(<MetadataSourcesForm initial={initial()} />);
    const mal = document.getElementById('mal')!;
    expect(mal.textContent).toContain('Off');
    fireEvent.change(screen.getByLabelText('Client ID'), { target: { value: 'abc' } });
    const testBtn = Array.from(mal.querySelectorAll('button')).find(
      (b) => b.textContent === 'Test',
    )!;
    fireEvent.click(testBtn);
    await waitFor(() => expect(mal.textContent).toContain('MyAnimeList answered'));
    expect(calls()).toEqual([
      { url: '/api/settings/mal/test', method: 'POST', body: { clientId: 'abc' } },
    ]);
  });

  it('does not run the slow FlareSolverr check on open; it reads Not checked', async () => {
    render(<MetadataSourcesForm initial={initial({ flaresolverrUrl: 'http://fs:8191' })} />);
    expect(await screen.findAllByText('Not checked')).not.toHaveLength(0);
    await new Promise((r) => setTimeout(r, 20));
    expect(calls().some((c) => c.url === '/api/settings/flaresolverr/test')).toBe(false);
  });
});
