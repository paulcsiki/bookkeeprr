// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { COPIED_MS, useCopyFeedback } from '@/lib/use-copy-feedback';

function stubClipboard(writeText: (text: string) => Promise<void>): void {
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  });
}

describe('useCopyFeedback', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows Copied, then clears it after COPIED_MS', async () => {
    vi.useFakeTimers();
    stubClipboard(() => Promise.resolve());
    const { result } = renderHook(() => useCopyFeedback());
    await act(async () => {
      result.current.copy('a', 'text');
      await Promise.resolve();
    });
    expect(result.current.copied).toBe('a');
    act(() => {
      vi.advanceTimersByTime(COPIED_MS);
    });
    expect(result.current.copied).toBeNull();
  });

  it('clears its pending timer on unmount', async () => {
    vi.useFakeTimers();
    stubClipboard(() => Promise.resolve());
    const { result, unmount } = renderHook(() => useCopyFeedback());
    await act(async () => {
      result.current.copy('a', 'text');
      await Promise.resolve();
    });
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('arms no timer when the copy finishes after unmount', async () => {
    vi.useFakeTimers();
    let resolveWrite: () => void = () => {};
    stubClipboard(
      () =>
        new Promise<void>((resolve) => {
          resolveWrite = resolve;
        }),
    );
    const { result, unmount } = renderHook(() => useCopyFeedback());
    act(() => {
      result.current.copy('a', 'text');
    });
    unmount();
    await act(async () => {
      resolveWrite();
      await Promise.resolve();
    });
    expect(vi.getTimerCount()).toBe(0);
  });
});
