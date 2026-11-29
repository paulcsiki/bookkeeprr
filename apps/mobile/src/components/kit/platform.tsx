import { createContext, useContext, type ReactNode } from 'react';
import { Platform } from 'react-native';

/**
 * The redesign models two platform idioms (the mock's Platform switch):
 *   ios     - iOS 26: floating glass tab bar + round Search button, glass round
 *             back / close buttons, centred sheet titles, swipe-to-remove rows.
 *   android - Material 3: full-width navigation bar with a pill indicator, a top
 *             search bar, left-aligned 22px titles, text confirm buttons in
 *             sheets, long-press instead of swipe, overflow drop menus.
 * Every kit component reads it through `useKitPlatform()`. It follows
 * `Platform.OS` unless a `KitPlatformProvider` overrides it (tests, previews).
 */
export type KitPlatform = 'ios' | 'android';

const Ctx = createContext<KitPlatform | null>(null);

export function KitPlatformProvider({
  platform,
  children,
}: {
  platform: KitPlatform;
  children: ReactNode;
}) {
  return <Ctx.Provider value={platform}>{children}</Ctx.Provider>;
}

export function useKitPlatform(): KitPlatform {
  const override = useContext(Ctx);
  if (override) return override;
  return Platform.OS === 'android' ? 'android' : 'ios';
}
