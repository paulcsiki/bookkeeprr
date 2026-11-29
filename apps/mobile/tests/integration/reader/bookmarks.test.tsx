import { renderHook, waitFor, act } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { AuthProvider } from '@/auth/AuthContext';
import { useBookmarks } from '@/api/hooks/useBookmarks';
import { server } from '../../mocks/server';

jest.mock('@/auth/token-store', () => ({
  tokenStore: {
    load: jest.fn().mockResolvedValue({
      serverUrl: 'https://srv',
      token: 't',
      refreshToken: 'r',
      expiresAt: '2099-01-01T00:00:00Z',
      certFingerprint: null,
    }),
    save: jest.fn(),
    clear: jest.fn(),
  },
}));

const BASE = 'https://srv';
const KEY = 'page:file:42';
const PATH = `${BASE}/api/reader/bookmarks/${encodeURIComponent(KEY)}`;

function makeWrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <AuthProvider>
        <QueryClientProvider client={qc}>{children}</QueryClientProvider>
      </AuthProvider>
    );
  };
}

const row = (id: number, page: number) => ({
  id,
  readableKey: KEY,
  position: page / 100,
  locator: { page },
  label: `Page ${page + 1}`,
  excerpt: null,
  note: null,
  deviceName: 'iPhone',
  createdAt: '2026-11-21T10:00:00.000Z',
});

// Regression (bug: bookmarks were not saved): mobile had no bookmark storage.
// The hook must load, create and delete through the server routes with the
// Bearer token, so a bookmark survives reopening the reader.
describe('useBookmarks', () => {
  it('lists, adds and deletes bookmarks through the server with Bearer auth', async () => {
    const store = [row(1, 10)];
    const auths: (string | null)[] = [];
    let posted: unknown = null;
    server.use(
      http.get(PATH, ({ request }) => {
        auths.push(request.headers.get('authorization'));
        return HttpResponse.json({ bookmarks: store });
      }),
      http.post(PATH, async ({ request }) => {
        auths.push(request.headers.get('authorization'));
        posted = await request.json();
        const created = row(2, 33);
        store.push(created);
        return HttpResponse.json(created, { status: 201 });
      }),
      http.delete(`${PATH}/:id`, ({ params, request }) => {
        auths.push(request.headers.get('authorization'));
        const i = store.findIndex((b) => b.id === Number(params.id));
        store.splice(i, 1);
        return HttpResponse.json({ ok: true });
      }),
    );

    const { result } = await renderHook(() => useBookmarks(KEY), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.bookmarks).toHaveLength(1));

    await act(async () => {
      await result.current.add.mutateAsync({
        position: 0.33,
        locator: { page: 33 },
        label: 'Page 34',
        excerpt: 'Ch. 61',
      });
    });
    expect(posted).toMatchObject({ position: 0.33, locator: { page: 33 }, label: 'Page 34' });
    await waitFor(() => expect(result.current.bookmarks.map((b) => b.id)).toEqual([1, 2]));

    await act(async () => {
      await result.current.remove.mutateAsync(1);
    });
    await waitFor(() => expect(result.current.bookmarks.map((b) => b.id)).toEqual([2]));
    expect(auths.every((a) => a === 'Bearer t')).toBe(true);
  });

  it('truncates a label built from a long chapter title before posting', async () => {
    let posted: { label?: string; excerpt?: string } | null = null;
    server.use(
      http.get(PATH, () => HttpResponse.json({ bookmarks: [] })),
      http.post(PATH, async ({ request }) => {
        posted = (await request.json()) as { label?: string; excerpt?: string };
        return HttpResponse.json(row(3, 5), { status: 201 });
      }),
    );
    const { result } = await renderHook(() => useBookmarks(KEY), { wrapper: makeWrapper() });
    await act(async () => {
      await result.current.add.mutateAsync({
        position: 0.05,
        locator: { page: 5 },
        label: `Chapter 1: ${'An extremely long chapter title '.repeat(12)}`,
        excerpt: 'x'.repeat(700),
      });
    });
    expect(posted!.label).toHaveLength(200);
    expect(posted!.label!.endsWith('\u2026')).toBe(true);
    expect(posted!.excerpt).toHaveLength(500);
  });
});
