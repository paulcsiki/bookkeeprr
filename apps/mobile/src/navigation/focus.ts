// Minimal shape of a React Navigation state for walking the focused path.
export type FocusPathState =
  { index?: number; routes: { name: string; state?: FocusPathState }[] } | undefined;

/**
 * Walks the focused-route path (each navigator's routes[index], descending into
 * nested navigators) and reports whether the Reader screen is the currently
 * focused screen. Only follows the focused index, so a Reader parked in a
 * background tab does not count.
 *
 * Used to get chrome out of the Reader's way on Android, where its
 * fullScreenModal is bounded to its navigator container: the phone tab bar
 * hides and the tablet sidebar inset collapses. On iOS the modal covers the
 * whole window anyway.
 */
export function isReaderFocused(state: FocusPathState): boolean {
  let s = state;
  while (s && s.routes && s.routes.length) {
    const route = s.routes[s.index ?? s.routes.length - 1];
    if (!route) return false;
    if (route.name === 'Reader') return true;
    s = route.state;
  }
  return false;
}
