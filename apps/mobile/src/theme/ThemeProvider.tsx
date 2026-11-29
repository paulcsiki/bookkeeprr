import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Appearance, Platform, useColorScheme } from 'react-native';
import * as SecureStore from '@/lib/secure-storage';
import {
  tokens as TOKEN_MAP,
  ACCENT_THEMES,
  COLOR_SCHEMES,
  type AccentTheme,
  type ColorScheme,
  type Tokens,
} from './tokens';

const STORAGE_KEY = 'bookkeeprr.theme.v1';

/** What the user picked: a fixed scheme, or follow the phone's light / dark setting. */
export type ThemeMode = ColorScheme | 'system';

interface ThemeState {
  accent: AccentTheme;
  /** The scheme in effect: the picked one, or the phone's when `mode` is 'system'. */
  scheme: ColorScheme;
  /** The pick itself (`scheme` unless it is 'system'). */
  mode: ThemeMode;
  tokens: Tokens;
  setAccent: (accent: AccentTheme) => void;
  /** Pick a fixed scheme (same as `setMode`). */
  setScheme: (scheme: ColorScheme) => void;
  setMode: (mode: ThemeMode) => void;
}

/** Sumi is a light-only accent and Shiro (galley) a dark-only one. */
export function accentFitsScheme(accent: AccentTheme, scheme: ColorScheme): boolean {
  if (accent === 'sumi') return scheme === 'light';
  if (accent === 'galley') return scheme === 'dark';
  return true;
}

const Ctx = createContext<ThemeState | null>(null);

interface Props {
  initialAccent?: AccentTheme;
  initialScheme?: ColorScheme;
  initialMode?: ThemeMode;
  children: ReactNode;
}

function isAccent(value: unknown): value is AccentTheme {
  return typeof value === 'string' && (ACCENT_THEMES as readonly string[]).includes(value);
}

function isScheme(value: unknown): value is ColorScheme {
  return typeof value === 'string' && (COLOR_SCHEMES as readonly string[]).includes(value);
}

function isMode(value: unknown): value is ThemeMode {
  return value === 'system' || isScheme(value);
}

export function ThemeProvider({
  initialAccent = 'tsundoku',
  initialScheme = 'dark',
  initialMode,
  children,
}: Props) {
  const [accent, setAccent] = useState<AccentTheme>(initialAccent);
  const [mode, setModeState] = useState<ThemeMode>(initialMode ?? initialScheme);
  const [hydrated, setHydrated] = useState(false);
  const systemScheme = useColorScheme();
  // Tell the OS which scheme the app is in, so the window, system alerts,
  // pickers, the keyboard and the Save Password sheet follow the app's own pick
  // and not only the phone's. 'unspecified' hands control back to the phone.
  // `useColorScheme` then reports the forced value, so leaving a forced mode
  // must re-read it: its store is refreshed synchronously by setColorScheme, and
  // the tick re-renders this provider to pick the real device value up again.
  // iOS only: on Android this is AppCompatDelegate.setDefaultNightMode, which can
  // recreate the activity (losing navigation and reader state), also at launch.
  // Owed: verify on the Android harness, then drop the gate (mobile-handoff.md).
  const [, setTick] = useState(0);
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    Appearance.setColorScheme(mode === 'system' ? 'unspecified' : mode);
    setTick((n) => n + 1);
  }, [mode]);
  const scheme: ColorScheme =
    mode === 'system' ? (systemScheme === 'light' ? 'light' : 'dark') : mode;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const raw = await SecureStore.getItemAsync(STORAGE_KEY);
        if (!cancelled && raw) {
          const parsed: unknown = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            const p = parsed as { accent?: unknown; scheme?: unknown; mode?: unknown };
            if (isAccent(p.accent)) setAccent(p.accent);
            // Older installs stored only the scheme: that is a fixed pick.
            if (isMode(p.mode)) setModeState(p.mode);
            else if (isScheme(p.scheme)) setModeState(p.scheme);
          }
        }
      } catch {
        /* no-op: persisted theme is best-effort */
      } finally {
        if (!cancelled) setHydrated(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    SecureStore.setItemAsync(STORAGE_KEY, JSON.stringify({ accent, scheme, mode })).catch(() => {
      /* no-op: persisted theme is best-effort */
    });
  }, [accent, scheme, mode, hydrated]);

  // An accent that does not fit the scheme in effect (Sumi in dark, Shiro in
  // light) goes back to the default: after picking the scheme, or when the
  // phone flips light / dark under "Match system".
  useEffect(() => {
    if (!accentFitsScheme(accent, scheme)) setAccent('tsundoku');
  }, [accent, scheme]);

  const tokensValue = TOKEN_MAP[accent][scheme];
  const value = useMemo<ThemeState>(
    () => ({
      accent,
      scheme,
      mode,
      tokens: tokensValue,
      setAccent,
      setScheme: setModeState,
      setMode: setModeState,
    }),
    [accent, scheme, mode, tokensValue],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTheme(): ThemeState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useTheme must be used inside ThemeProvider');
  return v;
}

export function useTokens(): Tokens {
  return useTheme().tokens;
}
