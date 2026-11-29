import { renderHook, act } from '@testing-library/react-native';
import { RESIZE_REINJECT_MS, useResizeReinject } from '@/features/reader/lib/useResizeReinject';

describe('useResizeReinject', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const setup = async (loaded = true) => {
    const reinject = jest.fn();
    const hook = await renderHook(
      ({ w, h }: { w: number; h: number }) => useResizeReinject(w, h, () => loaded, reinject),
      { initialProps: { w: 1032, h: 1376 } },
    );
    return { reinject, ...hook };
  };

  it('does nothing on mount', async () => {
    const { reinject } = await setup();
    await act(async () => jest.advanceTimersByTime(RESIZE_REINJECT_MS * 2));
    expect(reinject).not.toHaveBeenCalled();
  });

  it('lays out again once after a burst of resizes (same column count)', async () => {
    const { reinject, rerender } = await setup();
    await rerender({ w: 900, h: 1376 });
    await act(async () => jest.advanceTimersByTime(RESIZE_REINJECT_MS - 20));
    await rerender({ w: 840, h: 1376 });
    await act(async () => jest.advanceTimersByTime(RESIZE_REINJECT_MS - 20));
    expect(reinject).not.toHaveBeenCalled();
    await act(async () => jest.advanceTimersByTime(40));
    expect(reinject).toHaveBeenCalledTimes(1);
  });

  it('waits for the document to load', async () => {
    const { reinject, rerender } = await setup(false);
    await rerender({ w: 900, h: 1376 });
    await act(async () => jest.advanceTimersByTime(RESIZE_REINJECT_MS + 10));
    expect(reinject).not.toHaveBeenCalled();
  });
});
