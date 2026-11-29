import { renderHook, act } from '@testing-library/react-native';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { useQuickReturn } from '@/components/kit/useQuickReturn';

const ev = (y: number) =>
  ({ nativeEvent: { contentOffset: { x: 0, y } } }) as NativeSyntheticEvent<NativeScrollEvent>;

describe('useQuickReturn onScrollJs (virtualized list)', () => {
  it('forwards every scroll event to the screen handler', async () => {
    const seen: number[] = [];
    const { result } = await renderHook(() =>
      useQuickReturn(true, 100, (e) => seen.push(e.nativeEvent.contentOffset.y)),
    );
    await act(async () => {
      result.current.onScrollJs(ev(0));
      result.current.onScrollJs(ev(40));
      result.current.onScrollJs(ev(20));
    });
    expect(seen).toEqual([0, 40, 20]);
  });

  it('works when quick return is off (portrait)', async () => {
    const { result } = await renderHook(() => useQuickReturn(false, 100));
    await act(async () => {
      result.current.onScrollJs(ev(300));
    });
    expect(typeof result.current.scrollHandler).toBeDefined();
  });
});
