import { useEffect } from 'react';
import { create } from 'zustand';

/**
 * Lets a screen hide the phone shell's bottom tab bar (and the mini player
 * docked with it) while it is mounted, e.g. Downloads in iOS Select mode so the
 * floating remove bar sits at the bottom edge (foldable Downloads design).
 * Tablets and unfolded foldables draw no bottom tab bar, so it has no effect
 * there.
 */
export const useShellTabBarStore = create<{ hidden: boolean; count: number }>(() => ({
  hidden: false,
  count: 0,
}));

/** Counted hide: the bar returns only when every hider has released. */
export function pushHideShellTabBar(): void {
  useShellTabBarStore.setState((s) => ({ count: s.count + 1, hidden: true }));
}

export function popHideShellTabBar(): void {
  useShellTabBarStore.setState((s) => {
    const count = Math.max(0, s.count - 1);
    return { count, hidden: count > 0 };
  });
}

/** Hides the phone tab bar while `hidden` is true and the caller is mounted. */
export function useHideShellTabBar(hidden: boolean): void {
  useEffect(() => {
    if (!hidden) return undefined;
    pushHideShellTabBar();
    return popHideShellTabBar;
  }, [hidden]);
}
