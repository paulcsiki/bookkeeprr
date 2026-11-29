import { createContext, useContext, type ReactNode } from 'react';

/**
 * How much of the bottom edge the app shell's tab bar covers, provided by the
 * phone navigation shell (`AppTabs`) to every screen inside it.
 *
 *   overlay > 0  iOS: the floating glass tab bar sits over the content; scroll
 *                views pad their content by this much (plus breathing room) so
 *                the last row can scroll clear of it, and fixed layouts
 *                (`ScreenContainer`) stop above it.
 *   overlay = 0  Android: the M3 navigation bar is in layout flow, screens
 *                already end above it.
 *   null         Not inside the phone shell (onboarding, tablet, tests).
 */
export interface TabBarInset {
  overlay: number;
}

const Ctx = createContext<TabBarInset | null>(null);

export function TabBarInsetProvider({
  value,
  children,
}: {
  value: TabBarInset | null;
  children: ReactNode;
}) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTabBarInset(): TabBarInset | null {
  return useContext(Ctx);
}

/** Height of the iOS floating tab bar above the screen's bottom edge. */
export function iosTabBarOverlay(bottomInset: number, landscape = false): number {
  // Portrait: 62px capsule + max(safe-area bottom, 22px) below it. A phone
  // turned sideways gets the slim form: 52px capsule + max(inset, 8px).
  return landscape
    ? IOS_TAB_CAPSULE_LANDSCAPE + Math.max(bottomInset, 8)
    : IOS_TAB_CAPSULE + Math.max(bottomInset, 22);
}

export const IOS_TAB_CAPSULE = 62;
export const IOS_TAB_CAPSULE_LANDSCAPE = 52;
