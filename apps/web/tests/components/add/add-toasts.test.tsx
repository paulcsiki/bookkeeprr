/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  render,
  screen,
  fireEvent,
  waitFor,
  renderHook,
  act,
  within,
} from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AddDialog } from '@/components/add/AddDialog';
import { AddSheet } from '@/components/add/AddSheet';
import { useAddInfra } from '@/components/add/useAddInfra';
import { apiFetch } from '@/lib/api-fetch';
import type { DiscoverResult } from '@/app/api/discover/search/route';

const push = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api-fetch', () => ({ apiFetch: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push }) }));
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));

const mockFetch = apiFetch as unknown as ReturnType<typeof vi.fn>;
const json = (b: unknown, status = 200): Response =>
  new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });

function wrapper({ children }: { children: React.ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

const RESULT: DiscoverResult = {
  contentType: 'ebook',
  sourceId: 'ol:1',
  title: 'Dune',
  coverUrl: null,
  source: 'openlibrary',
  detail: null,
  inLib: false,
} as DiscoverResult;

function route(postStatus = 201): void {
  mockFetch.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === '/api/quality-profiles') return json([{ id: 1, name: 'Any' }]);
    if (url === '/api/readarr/v1/rootfolder') return json([{ id: 1, path: '/media' }]);
    if (url === '/api/series' && init?.method === 'POST') {
      return json(postStatus === 201 ? { id: 42 } : { error: 'series already exists' }, postStatus);
    }
    return json({}, 404);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => undefined;
  Element.prototype.releasePointerCapture = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;
});
afterEach(() => vi.unstubAllGlobals());

describe('add flow leads to the series', () => {
  it('quick add toast describes watching and offers View series', async () => {
    route();
    const { result } = renderHook(() => useAddInfra(), { wrapper });
    await waitFor(() => expect(mockFetch).toHaveBeenCalledWith('/api/quality-profiles'));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    await act(async () => {
      await result.current.quickAdd(RESULT);
    });
    const call = (toast.success as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(call[0]).toBe('Added "Dune"');
    expect(call[1].description).toBe('Searching for it now.');
    expect(call[1].action.label).toBe('View series');
    call[1].action.onClick();
    expect(push).toHaveBeenCalledWith('/library/42');
  });

  it('quick add View series closes the Add dialog before navigating', async () => {
    route();
    const close = vi.fn();
    const { result } = renderHook(() => useAddInfra({ onNavigate: close }), { wrapper });
    await waitFor(() => expect(mockFetch).toHaveBeenCalledWith('/api/quality-profiles'));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    await act(async () => {
      await result.current.quickAdd(RESULT);
    });
    const call = (toast.success as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    call[1].action.onClick();
    expect(close).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith('/library/42');
    expect(close.mock.invocationCallOrder[0]!).toBeLessThan(push.mock.invocationCallOrder[0]!);
  });

  it('configure sheet View series closes the Add dialog before navigating', async () => {
    route();
    const close = vi.fn();
    render(
      <AddSheet
        hit={{
          anilistId: 101,
          malId: null,
          titleEnglish: 'Meta Title',
          titleRomaji: null,
          titleNative: null,
          coverUrl: null,
          status: 'releasing',
          format: null,
          startYear: 2020,
          author: null,
        }}
        onClose={vi.fn()}
        onNavigate={close}
      />,
      { wrapper },
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Add' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    const call = (toast.success as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    call[1].action.onClick();
    expect(close).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith('/library/42');
    expect(close.mock.invocationCallOrder[0]!).toBeLessThan(push.mock.invocationCallOrder[0]!);
  });

  it('configure sheet toast offers View series', async () => {
    route();
    render(
      <AddSheet
        hit={{
          anilistId: 101,
          malId: null,
          titleEnglish: 'Meta Title',
          titleRomaji: null,
          titleNative: null,
          coverUrl: null,
          status: 'releasing',
          format: null,
          startYear: 2020,
          author: null,
        }}
        onClose={vi.fn()}
      />,
      { wrapper },
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Add' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    const call = (toast.success as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(call[0]).toBe('Added "series"');
    expect(call[1].action.label).toBe('View series');
    call[1].action.onClick();
    expect(push).toHaveBeenCalledWith('/library/42');
  });

  it('dialog row View opens the series page', async () => {
    {
      const impl = async (input: string | URL | Request) => {
        const u = new URL(input.toString(), 'http://x');
        if (u.pathname === '/api/discover/sources')
          return json({ sources: [], suwayomi: { sources: [] } });
        if (u.pathname === '/api/discover/search')
          return json({
            results: [{ ...RESULT, contentType: 'manga', inLib: true, inLibSeriesId: 42 }],
            tookMs: 1,
          });
        if (u.pathname === '/api/quality-profiles') return json([]);
        if (u.pathname === '/api/library/groups') return json({ groups: [] });
        return json({}, 404);
      };
      vi.stubGlobal('fetch', vi.fn(impl));
      mockFetch.mockImplementation(impl);
    }
    render(<AddDialog open onOpenChange={() => undefined} />, { wrapper });
    fireEvent.change(screen.getByPlaceholderText('Search by title…'), {
      target: { value: 'dune' },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'View' }));
    expect(push).toHaveBeenCalledWith('/library/42');
  });

  it('409 already-in-library toast links to the existing series', async () => {
    route(409);
    const { result } = renderHook(() => useAddInfra(), { wrapper });
    await waitFor(() => expect(mockFetch).toHaveBeenCalledWith('/api/quality-profiles'));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    await act(async () => {
      await result.current.quickAdd({ ...RESULT, inLibSeriesId: 7 } as DiscoverResult);
    });
    const call = (toast.info as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(call[0]).toBe('Dune is already in your library');
    expect(call[1].action.label).toBe('View series');
    call[1].action.onClick();
    expect(push).toHaveBeenCalledWith('/library/7');
  });

  it('row View goes to the series after Add & configure', async () => {
    const impl = async (input: string | URL | Request, init?: RequestInit) => {
      const u = new URL(input.toString(), 'http://x');
      if (u.pathname === '/api/discover/sources')
        return json({ sources: [], suwayomi: { sources: [] } });
      if (u.pathname === '/api/discover/search')
        return json({
          results: [
            {
              contentType: 'manga',
              sourceId: 'anilist:101',
              title: 'Meta Title',
              coverUrl: null,
              source: 'anilist',
              detail: null,
              inLib: false,
              sources: { anilist: 101 },
            },
          ],
          tookMs: 1,
        });
      if (u.pathname === '/api/quality-profiles') return json([{ id: 1, name: 'Any' }]);
      if (u.pathname === '/api/readarr/v1/rootfolder') return json([{ id: 1, path: '/media' }]);
      if (u.pathname === '/api/library/groups') return json({ groups: [] });
      if (u.pathname === '/api/series' && init?.method === 'POST')
        return json({ id: 42, titleEnglish: 'Meta Title' }, 201);
      return json({}, 404);
    };
    vi.stubGlobal('fetch', vi.fn(impl));
    mockFetch.mockImplementation(impl);
    render(<AddDialog open onOpenChange={() => undefined} />, { wrapper });
    fireEvent.change(screen.getByPlaceholderText('Search by title…'), {
      target: { value: 'meta' },
    });
    await screen.findAllByText('Meta Title');
    const more = await screen.findByRole('button', { name: 'More add options' });
    fireEvent.click(more);
    fireEvent.click(await screen.findByRole('menuitem', { name: /Add & configure/ }));
    const sheet = await screen.findByRole('dialog', { name: /Add Meta Title/ });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Add' }));
    fireEvent.click(await screen.findByRole('button', { name: 'View' }));
    expect(push).toHaveBeenCalledWith('/library/42');
  });

  it('row View goes to the series after a comic Add & configure', async () => {
    const impl = async (input: string | URL | Request, init?: RequestInit) => {
      const u = new URL(input.toString(), 'http://x');
      if (u.pathname === '/api/discover/sources')
        return json({ sources: [], suwayomi: { sources: [] } });
      if (u.pathname === '/api/discover/search')
        return json({
          results: [
            {
              contentType: 'comic',
              sourceId: 'comicvine:5',
              title: 'Comic Title',
              coverUrl: null,
              source: 'comicvine',
              detail: null,
              inLib: false,
              sources: { comicvine: 5 },
            },
          ],
          tookMs: 1,
        });
      if (u.pathname === '/api/quality-profiles') return json([{ id: 1, name: 'Any' }]);
      if (u.pathname === '/api/readarr/v1/rootfolder') return json([{ id: 1, path: '/media' }]);
      if (u.pathname === '/api/library/groups') return json({ groups: [] });
      if (u.pathname === '/api/series' && init?.method === 'POST')
        return json({ id: 42, titleEnglish: 'Comic Title' }, 201);
      return json({}, 404);
    };
    vi.stubGlobal('fetch', vi.fn(impl));
    mockFetch.mockImplementation(impl);
    render(<AddDialog open onOpenChange={() => undefined} />, { wrapper });
    fireEvent.change(screen.getByPlaceholderText('Search by title…'), {
      target: { value: 'comic' },
    });
    await screen.findAllByText('Comic Title');
    fireEvent.click(await screen.findByRole('button', { name: 'More add options' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /Add & configure/ }));
    const add = await screen.findByRole('button', { name: 'Add to library' });
    await waitFor(() => expect((add as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(add);
    const view = await screen.findByRole('button', { name: 'View' });
    push.mockClear(); // the sheet pushes the page itself; only the row View counts here
    fireEvent.click(view);
    expect(push).toHaveBeenCalledWith('/library/42');
  });
});

describe('Add dialog closes on View series', () => {
  it('Add & configure toast View series closes the dialog then pushes', async () => {
    const impl = async (input: string | URL | Request, init?: RequestInit) => {
      const u = new URL(input.toString(), 'http://x');
      if (u.pathname === '/api/discover/sources')
        return json({ sources: [], suwayomi: { sources: [] } });
      if (u.pathname === '/api/discover/search')
        return json({
          results: [
            {
              contentType: 'manga',
              sourceId: 'anilist:101',
              title: 'Meta Title',
              coverUrl: null,
              source: 'anilist',
              detail: null,
              inLib: false,
              sources: { anilist: 101 },
            },
          ],
          tookMs: 1,
        });
      if (u.pathname === '/api/quality-profiles') return json([{ id: 1, name: 'Any' }]);
      if (u.pathname === '/api/readarr/v1/rootfolder') return json([{ id: 1, path: '/media' }]);
      if (u.pathname === '/api/library/groups') return json({ groups: [] });
      if (u.pathname === '/api/series' && init?.method === 'POST')
        return json({ id: 42, titleEnglish: 'Meta Title' }, 201);
      return json({}, 404);
    };
    vi.stubGlobal('fetch', vi.fn(impl));
    mockFetch.mockImplementation(impl);
    const onOpenChange = vi.fn();
    render(<AddDialog open onOpenChange={onOpenChange} />, { wrapper });
    fireEvent.change(screen.getByPlaceholderText('Search by title…'), {
      target: { value: 'meta' },
    });
    await screen.findAllByText('Meta Title');
    fireEvent.click(await screen.findByRole('button', { name: 'More add options' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /Add & configure/ }));
    const sheet = await screen.findByRole('dialog', { name: /Add Meta Title/ });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    onOpenChange.mockClear();
    const call = (toast.success as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    call[1].action.onClick();
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(push).toHaveBeenCalledWith('/library/42');
    expect(onOpenChange.mock.invocationCallOrder[0]!).toBeLessThan(
      push.mock.invocationCallOrder[0]!,
    );
  });
});
