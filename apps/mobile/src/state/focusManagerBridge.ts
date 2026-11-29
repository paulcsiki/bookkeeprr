// Bridges React Native's AppState into TanStack Query's `focusManager`. The
// library's default focus detection listens for browser `visibilitychange`,
// which never fires in React Native, so without this every query counts as
// focused forever and `refetchIntervalInBackground: false` never pauses a poll.

import { AppState, type AppStateStatus } from 'react-native';
import { focusManager } from '@tanstack/react-query';

/** Route AppState changes into `focusManager`. Returns the teardown. */
export function wireFocusManager(): () => void {
  let remove: (() => void) | undefined;
  focusManager.setEventListener((handleFocus) => {
    const sub = AppState.addEventListener('change', (s: AppStateStatus) =>
      handleFocus(s === 'active'),
    );
    remove = () => sub.remove();
    return remove;
  });
  return () => {
    remove?.();
    // Back to the library default (a no-op listener outside the browser).
    focusManager.setEventListener(() => () => {});
  };
}
