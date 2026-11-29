import { View } from 'react-native';
import { READER_DIM_OVERLAY, READER_WARM_OVERLAY } from '@/theme/reader-themes';
import { useReaderTheme } from './ReaderThemeContext';

/** Opacity of the brightness dimmer at a 0..1 brightness (mock: 55% at zero). */
export function dimOpacity(brightness: number): number {
  return 0.55 * (1 - Math.max(0, Math.min(1, brightness)));
}

/** Opacity of the warm filter at a 0..1 warmth (mock: 40% at full). */
export function warmOpacity(warmth: number): number {
  return 0.4 * Math.max(0, Math.min(1, warmth));
}

/**
 * The brightness and warmth filters painted over the page (mock "light
 * overlays"). Touches pass through.
 */
export function LightOverlay() {
  const { brightness, warmth } = useReaderTheme();
  const dim = dimOpacity(brightness);
  const warm = warmOpacity(warmth);
  if (dim <= 0 && warm <= 0) return null;
  return (
    <View
      testID="reader-light-overlay"
      pointerEvents="none"
      style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 10 }}
    >
      {dim > 0 ? (
        <View
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: READER_DIM_OVERLAY,
            opacity: dim,
          }}
        />
      ) : null}
      {warm > 0 ? (
        <View
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: READER_WARM_OVERLAY,
            opacity: warm,
          }}
        />
      ) : null}
    </View>
  );
}
