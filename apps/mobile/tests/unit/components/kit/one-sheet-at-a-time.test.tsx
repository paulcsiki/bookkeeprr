import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { SHEET_HANDOFF_MS } from '@/components/kit';
import type { KitPlatform } from '@/components/kit';
import { useOneSheetAtATime } from '@/components/kit/useOneSheetAtATime';
import { wrapKit } from './helpers';

// A form sheet and the question it raises (Suwayomi Add options, then the
// volumes/chapters question): never both open, and on iOS the second only
// presents once the first has slid away, or iOS drops it.
async function mount(platform: KitPlatform, first: boolean, second: boolean) {
  return renderHook(({ a, b }: { a: boolean; b: boolean }) => useOneSheetAtATime(a, b), {
    initialProps: { a: first, b: second },
    wrapper: ({ children }: { children: ReactNode }) => wrapKit(<>{children}</>, platform),
  });
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it('iOS: the question waits until the form sheet has gone', async () => {
  const { result, rerender } = await mount('ios', true, false);
  expect(result.current).toEqual({ firstOpen: true, secondOpen: false });
  await rerender({ a: true, b: true });
  // Same render: the form closes and nothing else is presented yet.
  expect(result.current).toEqual({ firstOpen: false, secondOpen: false });
  await act(async () => {
    jest.advanceTimersByTime(SHEET_HANDOFF_MS);
  });
  expect(result.current).toEqual({ firstOpen: false, secondOpen: true });
});

it('iOS: answering the question brings the form back only after it has gone', async () => {
  const { result, rerender } = await mount('ios', true, true);
  expect(result.current).toEqual({ firstOpen: false, secondOpen: true });
  await rerender({ a: true, b: false });
  expect(result.current).toEqual({ firstOpen: false, secondOpen: false });
  await act(async () => {
    jest.advanceTimersByTime(SHEET_HANDOFF_MS);
  });
  expect(result.current).toEqual({ firstOpen: true, secondOpen: false });
});

it('Android switches at once', async () => {
  const { result, rerender } = await mount('android', true, false);
  await rerender({ a: true, b: true });
  await act(async () => {
    jest.advanceTimersByTime(0);
  });
  expect(result.current).toEqual({ firstOpen: false, secondOpen: true });
});

it('opening from nothing and closing are immediate', async () => {
  const { result, rerender } = await mount('ios', false, false);
  await rerender({ a: false, b: true });
  expect(result.current).toEqual({ firstOpen: false, secondOpen: true });
  await rerender({ a: false, b: false });
  expect(result.current).toEqual({ firstOpen: false, secondOpen: false });
});
