'use client';

import { useEffect } from 'react';
import { useTheme } from 'next-themes';
import { resolveSystem, useMode } from './mode';
import type { AccentTheme } from './ThemeProvider';

/** Accents that only work in one mode: Shiro (mono) is dark-only, Sumi (ink) light-only. */
export const ACCENT_MODE_ONLY: Partial<Record<AccentTheme, 'light' | 'dark'>> = {
  mono: 'dark',
  ink: 'light',
};

/**
 * Keeps the mode lock of the Shiro / Sumi accents whenever the effective mode
 * changes, not only when a mode is picked: with "Match system", the OS
 * switching between light and dark falls back to Tsundoku when the current
 * accent does not support the new mode. Render inside both <ModeProvider>
 * and <ThemeProvider>. Renders nothing.
 */
export function AccentModeLock(): null {
  const { theme, setTheme } = useTheme();
  const { mode, effectiveMode, hydrated } = useMode();
  useEffect(() => {
    // Before the stored mode is read the provider still says 'system'.
    if (!hydrated) return;
    // Resolve here rather than trusting effectiveMode, which the provider
    // updates one render after the mode changes.
    const eff = mode === 'system' ? resolveSystem() : mode;
    const only = ACCENT_MODE_ONLY[theme as AccentTheme];
    if (only !== undefined && only !== eff) setTheme('violet');
  }, [theme, mode, effectiveMode, hydrated, setTheme]);
  return null;
}
