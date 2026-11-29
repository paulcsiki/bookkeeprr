/** @vitest-environment jsdom */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StorageForm, type StorageFallbacks } from '@/app/(app)/settings/storage/StorageForm';
import { NamingForm } from '@/app/(app)/settings/naming/NamingForm';
import { AudiobookshelfCard } from '@/app/(app)/settings/library-sync/AudiobookshelfCard';
import { CalibreCard } from '@/app/(app)/settings/library-sync/CalibreCard';
import { NAMING_DEFAULTS_BY_TYPE } from '@/server/naming/defaults';

const apiFetch = vi.fn();
vi.mock('@/lib/api-fetch', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), message: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function bodyOf(url: string, method: string): unknown {
  const call = apiFetch.mock.calls.find(
    (c) => c[0] === url && (c[1] as RequestInit | undefined)?.method === method,
  );
  return call ? JSON.parse((call[1] as RequestInit).body as string) : undefined;
}

function wrap(ui: React.ReactNode): void {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

beforeEach(() => {
  apiFetch.mockReset();
  toast.success.mockReset();
  toast.error.mockReset();
});

const TYPES = ['manga', 'comic', 'light_novel', 'ebook', 'audiobook'] as const;
const emptyPaths = Object.fromEntries(
  TYPES.map((t) => [t, { libraryRoot: '', qbtCategory: '' }]),
) as Parameters<typeof StorageForm>[0]['initialPaths'];
const fallbacks = Object.fromEntries(
  TYPES.map((t) => [t, { libraryRoot: `/media/${t}`, qbtCategory: `bookkeeprr-${t}` }]),
) as StorageFallbacks;

describe('StorageForm', () => {
  function setup(): void {
    apiFetch.mockImplementation(async () => json({ ok: true }));
    render(
      <StorageForm
        initialPaths={emptyPaths}
        initialCleanup={{ mode: 'never', deleteFiles: false }}
        initialImageCache={{ enabled: false, dir: '' }}
        imageCacheDirDefault="/config/cache"
        fallbacks={fallbacks}
      />,
    );
  }

  it('saves paths, normalized cleanup and image cache through the save bar', async () => {
    setup();
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Manga library folder'), {
      target: { value: '/srv/manga' },
    });
    fireEvent.click(screen.getByRole('radio', { name: 'Seed ratio' }));
    fireEvent.change(screen.getByLabelText('Seed until ratio'), { target: { value: '1.5' } });
    fireEvent.click(screen.getByRole('switch', { name: 'Cache library covers' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Storage settings saved'));
    expect(bodyOf('/api/settings/storage', 'PUT')).toEqual({
      contentTypePaths: { ...emptyPaths, manga: { libraryRoot: '/srv/manga', qbtCategory: '' } },
      torrentCleanup: { mode: 'after_ratio', deleteFiles: false, ratio: 1.5 },
      imageCache: { enabled: true, dir: '' },
    });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull());
  });

  it('blocks saving an invalid seed ratio', () => {
    setup();
    fireEvent.click(screen.getByRole('radio', { name: 'Seed ratio' }));
    expect(screen.getByRole('button', { name: 'Save changes' })).toHaveProperty('disabled', true);
  });
});

describe('NamingForm', () => {
  const initial = { ...NAMING_DEFAULTS_BY_TYPE.manga };

  it('inserts a token at the caret of the focused template', () => {
    apiFetch.mockImplementation(async () => json({ ok: true }));
    wrap(<NamingForm initial={initial} contentType="manga" libraryRoot="/media/manga" />);
    const input = screen.getByLabelText('Volume file') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'AB' } });
    fireEvent.focus(input);
    input.setSelectionRange(1, 1);
    fireEvent.click(screen.getByRole('button', { name: 'Insert {series_year}' }));
    expect(input.value).toBe('A{series_year}B');
  });

  it('saves the draft templates and resets to defaults', async () => {
    apiFetch.mockImplementation(async () => json({ ok: true }));
    wrap(
      <NamingForm
        initial={{ ...initial, volume: '{series_title}.{ext}' }}
        contentType="manga"
        libraryRoot="/media/manga"
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Reset to defaults/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Saved'));
    expect(bodyOf('/api/settings/naming?contentType=manga', 'PUT')).toEqual({
      templates: initial,
    });
  });

  it('previews a sample of the content type being edited', () => {
    wrap(<NamingForm initial={{ ...NAMING_DEFAULTS_BY_TYPE.ebook }} contentType="ebook" />);
    expect(document.body.textContent).toMatch(/Project Hail Mary[^]*\.epub/);
    expect(document.body.textContent).not.toMatch(/\.cbz/);
    cleanup();
    wrap(<NamingForm initial={{ ...NAMING_DEFAULTS_BY_TYPE.audiobook }} contentType="audiobook" />);
    expect(document.body.textContent).toMatch(/\.m4b/);
    expect(document.body.textContent).not.toMatch(/\.cbz/);
  });

  it('blocks saving an invalid template', () => {
    wrap(<NamingForm initial={initial} contentType="manga" />);
    fireEvent.change(screen.getByLabelText('Volume file'), { target: { value: '{nope}' } });
    expect(screen.getByRole('button', { name: 'Save changes' })).toHaveProperty('disabled', true);
  });
});

describe('Library sync cards', () => {
  it('Audiobookshelf: checks status via the read-only libraries list and sends null to remove the token', async () => {
    apiFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/settings/library-sync/audiobookshelf' && !init?.method) {
        return json({
          baseUrl: 'http://abs:13378',
          apiToken: '••••••••',
          libraryId: 'lib1',
          contentTypes: ['audiobook'],
          enabled: true,
          configured: true,
        });
      }
      if (url === '/api/settings/library-sync/audiobookshelf/libraries') {
        return json({ libraries: [{ id: 'lib1', name: 'Audiobooks', mediaType: 'book' }] });
      }
      return json({ ok: true });
    });
    wrap(<AudiobookshelfCard />);
    await screen.findByText('Saved on the server');
    expect(screen.queryByDisplayValue('••••••••')).toBeNull();
    await screen.findByText('Connected');
    expect(
      apiFetch.mock.calls.some((c) => c[0] === '/api/settings/library-sync/audiobookshelf/test'),
    ).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Remove stored value' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Saved'));
    expect(bodyOf('/api/settings/library-sync/audiobookshelf', 'PATCH')).toEqual({
      baseUrl: 'http://abs:13378',
      apiToken: null,
      libraryId: 'lib1',
      contentTypes: ['audiobook'],
      enabled: true,
    });
  });

  it('Audiobookshelf: fields and Test stay usable while turned off', async () => {
    apiFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/settings/library-sync/audiobookshelf' && !init?.method) {
        return json({
          baseUrl: 'http://abs:13378',
          apiToken: '••••••••',
          libraryId: 'lib1',
          contentTypes: ['audiobook'],
          enabled: false,
          configured: false,
        });
      }
      if (url === '/api/settings/library-sync/audiobookshelf/libraries') {
        return json({ libraries: [{ id: 'lib1', name: 'Audiobooks', mediaType: 'book' }] });
      }
      return json({ ok: true });
    });
    wrap(<AudiobookshelfCard />);
    expect(await screen.findByDisplayValue('http://abs:13378')).toBeTruthy();
    expect(screen.getByText(/not used until you turn it on/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Send test scan/ })).toBeTruthy();
    expect(screen.getByText('Uses the saved settings.')).toBeTruthy();
  });

  it('Calibre: fields stay visible while turned off', async () => {
    apiFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/settings/library-sync/calibre' && !init?.method) {
        return json({
          baseUrl: 'http://calibre:8080',
          username: 'me',
          password: '••••••••',
          libraryId: '0',
          contentTypes: ['ebook'],
          enabled: false,
          configured: false,
        });
      }
      return json({ ok: true });
    });
    wrap(<CalibreCard />);
    expect(await screen.findByDisplayValue('http://calibre:8080')).toBeTruthy();
    expect(screen.getByText(/not used until you turn it on/i)).toBeTruthy();
  });

  it('Calibre: keeps the stored password ("") when saving other fields', async () => {
    apiFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/settings/library-sync/calibre' && !init?.method) {
        return json({
          baseUrl: 'http://calibre:8080',
          username: 'me',
          password: '••••••••',
          libraryId: '0',
          contentTypes: ['ebook'],
          enabled: true,
          configured: true,
        });
      }
      return json({ ok: true });
    });
    wrap(<CalibreCard />);
    await screen.findByText('Saved on the server');
    fireEvent.click(screen.getByRole('button', { name: 'Audiobooks' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Saved'));
    expect(bodyOf('/api/settings/library-sync/calibre', 'PATCH')).toEqual({
      baseUrl: 'http://calibre:8080',
      username: 'me',
      password: '',
      libraryId: '0',
      contentTypes: ['ebook', 'audiobook'],
      enabled: true,
    });
  });
});
