import type { SuwayomiMatchParams } from '@/navigation/types';

type Nav = {
  getState(): { routeNames?: string[] } | undefined;
  getParent(): Nav | undefined;
  navigate(...args: unknown[]): void;
  goBack(): void;
};

/** The Discover stack with `DiscoverHome` beneath the match step, so back returns to it. */
function discoverState(params: SuwayomiMatchParams) {
  return {
    state: {
      index: 1,
      routes: [{ name: 'DiscoverHome' }, { name: 'SuwayomiMatch', params }],
    },
  };
}

/**
 * A function that pushes the Suwayomi match step from wherever the detail
 * sheet is (the Discover stack, the tab shell, or the root Search screen,
 * which is left first), or null when no navigator can.
 */
export function suwayomiMatchOpener(nav: unknown): ((p: SuwayomiMatchParams) => void) | null {
  let cur = nav as Nav | undefined;
  while (cur && typeof cur.getState === 'function') {
    const names = cur.getState()?.routeNames ?? [];
    const here = cur;
    if (names.includes('SuwayomiMatch')) return (p) => here.navigate('SuwayomiMatch', p);
    if (names.includes('Discover')) return (p) => here.navigate('Discover', discoverState(p));
    if (names.includes('App')) {
      return (p) => {
        here.goBack();
        here.navigate('App', { screen: 'Discover', params: discoverState(p) });
      };
    }
    cur = typeof cur.getParent === 'function' ? cur.getParent() : undefined;
  }
  return null;
}
