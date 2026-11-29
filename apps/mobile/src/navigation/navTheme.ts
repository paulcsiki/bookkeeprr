import { DarkTheme, DefaultTheme, type Theme } from '@react-navigation/native';
import type { ColorScheme, Tokens } from '@/theme/tokens';

/**
 * The navigation theme for the scheme the app actually renders. Without one the
 * container falls back to the light default, and the native iOS tab bar
 * (`Tabs.Host colorScheme={dark ? 'dark' : 'light'}`) then forces light glass over
 * a dark app. Colours come from the tokens, never literals.
 */
export function navTheme(scheme: ColorScheme, t: Tokens): Theme {
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  return {
    ...base,
    dark: scheme === 'dark',
    colors: {
      ...base.colors,
      primary: t.primary,
      background: t.bg,
      card: t.surface,
      text: t.text,
      border: t.border,
    },
  };
}
