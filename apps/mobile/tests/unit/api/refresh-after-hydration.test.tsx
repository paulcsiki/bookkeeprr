/**
 * When a series finishes hydrating (comic issues, manga chapter sync,
 * NovelUpdates chapters, Refresh metadata), its chapters and acquisition
 * state are refetched; nothing else does it on React Native.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { useRefreshAfterHydration } from '@/api/hooks/useSeriesDetail';

jest.mock('@/auth/AuthContext', () => ({
  useAuth: () => ({ state: { status: 'unauthenticated' }, signOut: jest.fn() }),
}));

it('refetches chapters and acquisition when hydrating goes true -> false', async () => {
  const qc = new QueryClient();
  const spy = jest.spyOn(qc, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  const { rerender } = await renderHook(
    ({ h }: { h: boolean }) => useRefreshAfterHydration(7, h),
    { wrapper, initialProps: { h: true } },
  );
  expect(spy).not.toHaveBeenCalled();
  await rerender({ h: true });
  expect(spy).not.toHaveBeenCalled();
  await rerender({ h: false });
  expect(spy).toHaveBeenCalledWith({ queryKey: ['series-chapters', 7] });
  expect(spy).toHaveBeenCalledWith({ queryKey: ['series', 7, 'acquisition'] });
  spy.mockClear();
  await rerender({ h: false });
  expect(spy).not.toHaveBeenCalled();
});
