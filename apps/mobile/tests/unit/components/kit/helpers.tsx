import type { ReactElement } from 'react';
import { render, type RenderResult } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { tokens } from '@/theme/tokens';
import { KitPlatformProvider, type KitPlatform } from '@/components/kit';

/** Default-theme dark tokens (ThemeProvider's initial accent + scheme). */
export const T = tokens.tsundoku.dark;

/** The providers `renderKit` adds; use it around the element passed to `rerender`. */
export function wrapKit(ui: ReactElement, platform: KitPlatform = 'ios'): ReactElement {
  return (
    <ThemeProvider>
      <KitPlatformProvider platform={platform}>{ui}</KitPlatformProvider>
    </ThemeProvider>
  );
}

export function renderKit(ui: ReactElement, platform: KitPlatform = 'ios'): Promise<RenderResult> {
  return render(wrapKit(ui, platform)) as unknown as Promise<RenderResult>;
}

/** Flattened style of a host element (resolves arrays and Pressable functions). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function styleOf(el: { props: { style?: any } }): Record<string, any> {
  return StyleSheet.flatten(el.props.style) ?? {};
}
