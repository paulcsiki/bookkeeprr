import { useState, type ReactNode } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import FastImage from 'react-native-fast-image';
import Svg, { Defs, LinearGradient, Stop, Rect } from 'react-native-svg';
import { ImageOff } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { mixSolid } from '@/theme/color';
import { useAuth } from '@/auth/AuthContext';
import { serverAssetHeaders } from '@/api/asset';
import type { ContentType } from '@/api/schemas';

type Size = 'sm' | 'md' | 'lg';

interface Props {
  uri?: string | null | undefined;
  hue?: number | undefined;
  title?: string | undefined;
  size?: Size | undefined;
  ratio?: number | undefined;
  flush?: boolean | undefined; // drop the border + rounding (full-bleed hero use)
  /**
   * Redesign fallback: when set, a missing or broken image shows the mock's
   * type-tinted card (40% type accent into the card surface) with an ImageOff
   * glyph and the title. Without it the legacy hue gradient is used.
   */
  type?: ContentType | undefined;
  /** Corner radius override (mock: 8 default, 6 for list thumbnails, 12+ for heroes). */
  radius?: number | undefined;
  testID?: string | undefined;
  children?: ReactNode | undefined;
}

// Series cover. A real cover URL fills the tile; same-origin /api/img URIs get
// the Bearer header. If the image is missing or fails to load, the fallback
// shows instead (type-tinted when `type` is set, else the hue gradient).
/** The FastImage source: the bearer goes only to the server's own origin. */
function imageSource(uri: string, serverUrl: string, token: string) {
  const headers = serverAssetHeaders(serverUrl, token, uri);
  return headers ? { uri, headers } : { uri };
}

export function Cover({
  uri,
  hue = 263,
  title,
  size = 'md',
  ratio = 2 / 3,
  flush = false,
  type,
  radius: radiusOverride,
  testID,
  children,
}: Props) {
  const t = useTokens();
  const { state } = useAuth();
  // Remember which URI failed so a new URI gets a fresh attempt.
  const [brokenUri, setBrokenUri] = useState<string | null>(null);
  const token = state.status === 'authenticated' ? state.creds.token : '';
  // Only the server's own origin gets the bearer (serverAssetHeaders).
  const serverUrl =
    state.status === 'authenticated' ? state.creds.serverUrl.replace(/\/$/, '') : '';
  const radius = flush ? 0 : (radiusOverride ?? (size === 'sm' ? 4 : 8));
  const showImage = !!uri && brokenUri !== uri;
  const typeTint = type
    ? mixSolid(
        { manga: t.manga, comic: t.comic, novel: t.novel, ebook: t.ebook, audio: t.audio }[type],
        t.surface,
        0.4,
      )
    : null;
  return (
    <View
      testID={testID}
      style={{
        position: 'relative',
        width: '100%',
        aspectRatio: ratio,
        borderRadius: radius,
        overflow: 'hidden',
        borderWidth: flush ? 0 : 1,
        borderColor: t.border,
        justifyContent: 'flex-end',
        backgroundColor: t.elevated2,
      }}
    >
      {typeTint ? (
        !showImage ? (
          <>
            <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
              <Defs>
                <LinearGradient id="covertype" x1="0.33" y1="0" x2="0.67" y2="1">
                  <Stop offset="0" stopColor={typeTint} />
                  <Stop offset="1" stopColor={t.surface} />
                </LinearGradient>
              </Defs>
              <Rect x="0" y="0" width="100%" height="100%" fill="url(#covertype)" />
            </Svg>
            <View
              testID={testID ? `${testID}-fallback` : 'cover-fallback'}
              style={[
                StyleSheet.absoluteFill,
                { alignItems: 'center', justifyContent: 'center', padding: 8, gap: 6 },
              ]}
            >
              <ImageOff size={16} color={t.textMuted} />
              {title && size !== 'sm' ? (
                <Text
                  numberOfLines={2}
                  style={{
                    textAlign: 'center',
                    fontFamily: fonts.display.semibold,
                    fontSize: size === 'lg' ? 18 : 12,
                    lineHeight: size === 'lg' ? 22 : 14,
                    color: t.text,
                    opacity: 0.8,
                  }}
                >
                  {title}
                </Text>
              ) : null}
            </View>
          </>
        ) : null
      ) : (
        <>
          <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
            <Defs>
              <LinearGradient id="coverbg" x1="0" y1="0" x2="0.34" y2="1">
                <Stop offset="0" stopColor={`hsl(${hue} 35% 22%)`} />
                <Stop offset="0.6" stopColor={`hsl(${hue} 30% 12%)`} />
                <Stop offset="1" stopColor={t.coverBase} />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="100%" fill="url(#coverbg)" />
          </Svg>

          {title && size !== 'sm' && !showImage ? (
            <Text
              numberOfLines={3}
              style={{
                margin: size === 'lg' ? 16 : 9,
                fontFamily: fonts.display.semibold,
                fontSize: size === 'lg' ? 22 : 12,
                letterSpacing: -0.3,
                lineHeight: size === 'lg' ? 25 : 14,
                color: t.coverTitle,
                textShadowColor: t.coverTitleShadow,
                textShadowOffset: { width: 0, height: 1 },
                textShadowRadius: 4,
              }}
            >
              {title}
            </Text>
          ) : null}
        </>
      )}

      {showImage ? (
        <FastImage
          source={imageSource(uri, serverUrl, token)}
          onError={() => setBrokenUri(uri)}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      {children}
    </View>
  );
}
