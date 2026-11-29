import { act, renderHook } from '@testing-library/react-native';
import { UNDO_MS, usePendingRemoval } from '@/features/downloads/usePendingRemoval';
import { useToasts } from '@/state/toastStore';
import type { DownloadUnit } from '@/features/downloads/model';

const unit = (key: string) => ({ key, source: 'disk' }) as unknown as DownloadUnit;

beforeEach(() => {
  jest.useFakeTimers();
  useToasts.setState({ toasts: [] });
});
afterEach(() => jest.useRealTimers());

it('Undo still works after the screen unmounts, and nothing is deleted', async () => {
  const commit = jest.fn().mockResolvedValue(undefined);
  const { result, unmount } = await renderHook(() => usePendingRemoval(commit));
  await act(async () => result.current.remove([unit('a')], 'Removed 1 title'));
  await unmount();
  expect(commit).not.toHaveBeenCalled();
  const t = useToasts.getState().toasts.at(-1)!;
  await act(async () => t.action!.onPress());
  await act(async () => {
    jest.advanceTimersByTime(UNDO_MS + 100);
  });
  expect(commit).not.toHaveBeenCalled();
});

it('commits on timeout even when the screen has unmounted', async () => {
  const commit = jest.fn().mockResolvedValue(undefined);
  const { result, unmount } = await renderHook(() => usePendingRemoval(commit));
  await act(async () => result.current.remove([unit('a')], 'Removed 1 title'));
  await unmount();
  await act(async () => {
    jest.advanceTimersByTime(UNDO_MS + 100);
  });
  expect(commit).toHaveBeenCalledWith([unit('a')]);
});

it('a remounted screen still hides rows that are waiting for their Undo window', async () => {
  const commit = jest.fn().mockResolvedValue(undefined);
  const first = await renderHook(() => usePendingRemoval(commit));
  await act(async () => first.result.current.remove([unit('b')], 'Removed 1 title'));
  await first.unmount();
  const second = await renderHook(() => usePendingRemoval(commit));
  expect(second.result.current.pending.has('b')).toBe(true);
  await act(async () => {
    jest.advanceTimersByTime(UNDO_MS + 100);
  });
  expect(second.result.current.pending.has('b')).toBe(false);
});
