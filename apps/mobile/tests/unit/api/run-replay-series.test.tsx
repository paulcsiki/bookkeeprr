/** A per-series replay posts `{ windowDays, seriesId }`, like web's "Replay matcher". */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { useAuth, AuthProvider } from '@/auth/AuthContext';
import { useRunReplay } from '@/api/hooks/useMatcherActions';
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

it('sends the series id and reports the run', async () => {
  let body: unknown = null;
  server.use(
    http.post('https://srv/api/settings/matcher/replays', async ({ request }) => {
      body = await request.json();
      return HttpResponse.json({ runId: 31 }, { status: 202 });
    }),
  );
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <AuthProvider>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </AuthProvider>
  );
  const { result } = await renderHook(() => ({ auth: useAuth(), m: useRunReplay() }), {
    wrapper,
  });
  await waitFor(() => expect(result.current.auth.state.status).toBe('authenticated'));
  let r: unknown;
  await act(async () => {
    r = await result.current.m.mutateAsync({ windowDays: 90, seriesId: 5 });
  });
  expect(body).toEqual({ windowDays: 90, seriesId: 5 });
  expect(r).toEqual({ runId: 31, alreadyRunning: false });
});
