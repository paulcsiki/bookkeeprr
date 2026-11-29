import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react-native';
import { useAddSeries } from '@/api/hooks/useAddSeries';
import { AuthProvider, useAuth } from '@/auth/AuthContext';

jest.mock('@/auth/token-store', () => ({
  tokenStore: {
    load: jest.fn().mockResolvedValue({
      serverUrl: 'https://srv',
      token: 't',
      refreshToken: 'r',
      expiresAt: '2026-08-25T00:00:00Z',
      certFingerprint: null,
    }),
    save: jest.fn(),
    clear: jest.fn(),
  },
}));

const wrapper = ({ children }: { children: React.ReactNode }) => {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return (
    <AuthProvider>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </AuthProvider>
  );
};

describe('M2 hooks (against MSW)', () => {
  it('useAddSeries mutate resolves', async () => {
    const { result } = await renderHook(() => ({ auth: useAuth(), add: useAddSeries() }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.auth.state.status).toBe('authenticated'));
    await result.current.add.mutateAsync({
      sourceId: 'anilist:1',
      contentType: 'manga',
      qualityProfileId: 1,
    });
  });
});
