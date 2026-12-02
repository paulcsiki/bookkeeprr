import { Image, StyleSheet, View, useWindowDimensions } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useAuth } from '@/auth/AuthContext';
import { resolveAssetUri, serverAssetHeaders } from '@/api/asset';
import type { ContentType, ReaderContentType } from '@/api/schemas';
import { useTokens } from '@/theme/ThemeProvider';
import { mixSolid, toRgbString } from '@/theme/color';
import { useReaderTheme } from './ReaderThemeContext';

/** Map the server reader content type to the mobile pill / cover type. */
export function mobileTypeOf(c: ReaderContentType | string): ContentType {
  if (c === 'light_novel') return 'novel';
  if (c === 'audiobook') return 'audio';
  if (c === 'manga' || c === 'comic' || c === 'ebook') return c;
  return 'ebook';
}

/** A cover URL the device can load, plus the bearer header for same-origin covers. */
export function useCoverSource(coverUrl: string | null | undefined) {
  const { state } = useAuth();
  const serverUrl = state.status === 'authenticated' ? state.creds.serverUrl : '';
  const token = state.status === 'authenticated' ? state.creds.token : '';
  const uri = resolveAssetUri(serverUrl, coverUrl);
  if (!uri) return null;
  const headers = serverAssetHeaders(serverUrl, token, uri);
  return headers ? { uri, headers } : { uri };
}

/**
 * The blurred cover backdrop (mock loading screen and audio player): the
 * cover scaled up and blurred (RN `Image.blurRadius`, no extra native module),
 * fading into the reader page colour. Without a cover, a soft glow in the
 * content type's colour. `height` is the share of the screen it covers.
 */
export function BlurredCover({
  coverUrl,
  contentType,
  opacity = 0.6,
  height = '100%',
}: {
  coverUrl: string | null | undefined;
  contentType: ReaderContentType | string;
  opacity?: number;
  height?: `${number}%`;
}) {
  const t = useTokens();
  const { palette } = useReaderTheme();
  const { width: winW, height: winH } = useWindowDimensions();
  const source = useCoverSource(coverUrl);
  const pageRgb = toRgbString(palette.page);
  const type = mobileTypeOf(contentType);
  const glow = mixSolid(
    { manga: t.manga, comic: t.comic, novel: t.novel, ebook: t.ebook, audio: t.audio }[type],
    palette.page,
    0.45,
  );
  return (
    <View
      testID="reader-blurred-cover"
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}
    >
      {source ? (
        <Image
          source={source}
          blurRadius={40}
          resizeMode="cover"
          style={{ width: '100%', height, opacity, transform: [{ scale: 1.25 }] }}
        />
      ) : (
        <View style={{ width: '100%', height, backgroundColor: glow, opacity }} />
      )}
      <Svg
        key={`${Math.round(winW)}x${Math.round(winH)}`}
        style={StyleSheet.absoluteFill}
        width="100%"
        height="100%"
      >
        <Defs>
          <LinearGradient id="readerfade" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={pageRgb} stopOpacity={0.3} />
            <Stop
              offset={height === '100%' ? '0.88' : '0.62'}
              stopColor={pageRgb}
              stopOpacity={1}
            />
            <Stop offset="1" stopColor={pageRgb} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#readerfade)" />
      </Svg>
    </View>
  );
}
