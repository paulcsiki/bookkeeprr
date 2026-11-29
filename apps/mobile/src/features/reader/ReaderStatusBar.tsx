import { StatusBar, type StatusBarStyle } from 'react-native';
import type { ReaderThemeKey } from '@/theme/reader-themes';
import { useReaderTheme } from './ReaderThemeContext';

/** Status bar icons that read on a reader page: light icons on dark and OLED. */
export function readerStatusBarStyle(key: ReaderThemeKey): StatusBarStyle {
  return key === 'dark' || key === 'oled' ? 'light-content' : 'dark-content';
}

/**
 * The status bar while a reader is open. It follows the page on screen, not
 * the app's mode (a dark reader in light app mode needs light icons). Mounted
 * last, it wins over the app-wide `ThemedStatusBar`; unmounting hands back.
 */
export function ReaderStatusBar() {
  const { effectiveKey } = useReaderTheme();
  return <StatusBar barStyle={readerStatusBarStyle(effectiveKey)} />;
}
