import { useMemo } from 'react';
import { View, Text } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { create } from 'qrcode';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';

/** Rendered size of the QR square, in points. */
const SIZE = 200;
/** Quiet zone around the modules, in modules (web renders with margin 2). */
const MARGIN = 2;

/**
 * Encode `text` as a QR (error correction M) and turn its modules into one SVG
 * path, one `h` run per horizontal stretch of dark modules. `size` is the
 * viewBox edge in modules, quiet zone included.
 */
export function qrPath(text: string): { path: string; size: number } {
  const { modules } = create(text, { errorCorrectionLevel: 'M' });
  const n = modules.size;
  let path = '';
  for (let row = 0; row < n; row++) {
    let col = 0;
    while (col < n) {
      if (!modules.get(row, col)) {
        col++;
        continue;
      }
      const start = col;
      while (col < n && modules.get(row, col)) col++;
      path += `M${start + MARGIN} ${row + MARGIN}h${col - start}v1h-${col - start}z`;
    }
  }
  return { path, size: n + MARGIN * 2 };
}

interface Props {
  /** The pairing link to encode, or null to show the placeholder. */
  value: string | null;
  placeholder?: string;
  placeholderTone?: 'muted' | 'warn';
}

/** The pairing QR: dark modules on the fixed light QR surface. */
export function PairQr({ value, placeholder = 'loading', placeholderTone = 'muted' }: Props) {
  const t = useTokens();
  // The screen re-renders every second for its countdown; only re-encode when
  // the payload changes.
  const qr = useMemo(() => (value === null ? null : qrPath(value)), [value]);
  return (
    // The testID sits on the native View, not the Svg, so Maestro can find it.
    <View
      testID={qr !== null ? 'pair-qr' : 'pair-qr-placeholder'}
      style={{
        width: SIZE,
        height: SIZE,
        borderRadius: 8,
        backgroundColor: t.qrSurface,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {qr !== null ? (
        <Svg
          width={SIZE}
          height={SIZE}
          viewBox={`0 0 ${qr.size} ${qr.size}`}
          accessibilityLabel="Sign-in QR code"
        >
          <Path d={qr.path} fill={t.qrModule} />
        </Svg>
      ) : (
        <Text
          style={{
            fontFamily: fonts.mono.regular,
            fontSize: 11,
            color: placeholderTone === 'warn' ? t.warn : t.textMuted,
            paddingHorizontal: 12,
            textAlign: 'center',
          }}
        >
          {placeholder}
        </Text>
      )}
    </View>
  );
}
