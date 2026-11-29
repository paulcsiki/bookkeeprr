/**
 * A newer server can add a dashboard widget this build doesn't know: the
 * prefs still parse (Home keeps the user's order) and a Customize save sends
 * the unknown id back in place (the server needs every id).
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { DashboardPrefs, keepUnknownWidgets } from '@/api/schemas';
import { useAuth, AuthProvider } from '@/auth/AuthContext';
import { useDashboardPrefs, useSetDashboardPrefs } from '@/api/hooks/useDashboardPrefs';
import { mergePrefs } from '@/features/dashboard/model';
import { server } from '../../mocks/server';

jest.mock('@/auth/token-store', () => ({
  tokenStore: {
    load: jest.fn().mockResolvedValue({
      serverUrl: 'https://srv',
      token: 't',
      refreshToken: 'r',
      expiresAt: '2999-01-01T00:00:00Z',
      certFingerprint: null,
    }),
    save: jest.fn(),
    clear: jest.fn(),
  },
}));

const KNOWN = [
  'recent',
  'continue',
  'personal',
  'goals',
  'leaderboard',
  'format',
  'feed',
  'releases',
  'server',
];
const stored = {
  order: ['recent', 'continue', 'wishlist', ...KNOWN.slice(2)],
  enabled: Object.fromEntries([...KNOWN, 'wishlist'].map((id) => [id, id !== 'wishlist'])),
};

it('parses prefs with an unknown widget and keeps the user order', () => {
  const parsed = DashboardPrefs.parse(stored);
  const merged = mergePrefs(parsed);
  expect(merged.order[0]).toBe('recent');
  expect(merged.order).not.toContain('wishlist');
});

it('puts unknown widgets back in place on save', () => {
  const merged = mergePrefs(DashboardPrefs.parse(stored));
  const next = keepUnknownWidgets(merged, stored);
  expect(next.order).toEqual(stored.order);
  expect(next.enabled.wishlist).toBe(false);
});

it('a Customize save PUTs every id the server knows', async () => {
  let put: { order: string[] } | null = null;
  server.use(
    http.get('https://srv/api/dashboard/prefs', () => HttpResponse.json(stored)),
    http.put('https://srv/api/dashboard/prefs', async ({ request }) => {
      put = (await request.json()) as { order: string[] };
      return HttpResponse.json(put);
    }),
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <AuthProvider>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </AuthProvider>
  );
  const { result } = await renderHook(
    () => ({ auth: useAuth(), q: useDashboardPrefs(), save: useSetDashboardPrefs() }),
    { wrapper },
  );
  await waitFor(() => expect(result.current.q.data).toBeTruthy());
  const merged = mergePrefs(result.current.q.data);
  await act(async () => {
    await result.current.save.mutateAsync(merged);
  });
  expect(put!.order).toEqual(stored.order);
});
