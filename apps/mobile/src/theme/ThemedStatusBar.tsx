import { StatusBar, type StatusBarStyle } from 'react-native';
import { useTheme } from './ThemeProvider';
import type { ColorScheme } from './tokens';

/** Status bar icons that read on the app surface: dark icons on light, light on dark. */
export function statusBarStyleFor(scheme: ColorScheme): StatusBarStyle {
  return scheme === 'light' ? 'dark-content' : 'light-content';
}

/**
 * The app-wide status bar, following the scheme in effect (Light, Dark or
 * Match system). Render inside ThemeProvider. A screen that forces its own
 * surface (e.g. a dark reader) can still render its own `<StatusBar>`.
 */
export function ThemedStatusBar() {
  const { scheme } = useTheme();
  return <StatusBar barStyle={statusBarStyleFor(scheme)} />;
}
