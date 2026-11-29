import { create } from 'zustand';

/**
 * The bottom safe-area inset UIKit reports inside a tab of the native iOS tab
 * bar: distance from the screen's bottom edge to the top of the bar (and of the
 * docked mini player while it shows). Written by `NativeTabScene`; read by
 * `usePhoneTabInset` so screens clear the bar by what the system measured.
 */
export const useNativeTabInsetStore = create<{ bottom: number }>(() => ({ bottom: 0 }));

export function reportNativeTabBottom(bottom: number): void {
  if (useNativeTabInsetStore.getState().bottom !== bottom) {
    useNativeTabInsetStore.setState({ bottom });
  }
}
