import { renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { SHEET_HANDOFF_MS, useSheetHandoff } from '@/components/kit';
import type { KitPlatform } from '@/components/kit';
import { wrapKit } from './helpers';

// Opening a sheet as another closes: iOS drops a modal presented while one is
// still on screen, so the next step waits for the closing sheet there.
async function handoffFor(platform: KitPlatform) {
  const { result } = await renderHook(() => useSheetHandoff(), {
    wrapper: ({ children }: { children: ReactNode }) => wrapKit(<>{children}</>, platform),
  });
  return result.current;
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it('runs at once on Android', async () => {
  const next = jest.fn();
  (await handoffFor('android'))(next);
  expect(next).toHaveBeenCalledTimes(1);
});

it('waits for the closing sheet on iOS', async () => {
  const next = jest.fn();
  (await handoffFor('ios'))(next);
  expect(next).not.toHaveBeenCalled();
  jest.advanceTimersByTime(SHEET_HANDOFF_MS);
  expect(next).toHaveBeenCalledTimes(1);
});
