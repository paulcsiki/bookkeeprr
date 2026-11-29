import { useEffect, useRef } from 'react';
import { Animated, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Check, ChevronRight } from 'lucide-react-native';
import type { ReaderManifest } from '@/api/schemas';
import { Cover } from '@/components/kit';
import { useLayout } from '@/responsive/useLayout';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { useReaderTheme } from './ReaderThemeContext';
import { mobileTypeOf, useCoverSource } from './BlurredCover';
import { hoursMinutes } from './lib/audio-chapters';

export type FinishedStat = { label: string; value: string };

/** The four facts on the Finished screen (mirrors the web `finishedStats`). */
export function finishedStats(
  manifest: ReaderManifest,
  sessionMinutes: number,
  paceLabel: string,
): FinishedStat[] {
  const length: FinishedStat =
    manifest.reader === 'audio'
      ? { label: 'Length', value: hoursMinutes(manifest.totalSec ?? 0) }
      : manifest.pageCount
        ? { label: 'Pages', value: String(manifest.pageCount) }
        : {
            label: 'Chapters',
            value: String(manifest.toc?.length || manifest.spine?.length || 1),
          };
  return [
    {
      label: manifest.reader === 'audio' ? 'Listened' : 'Read in',
      value: hoursMinutes(Math.max(0, sessionMinutes) * 60),
    },
    length,
    { label: 'Pace', value: paceLabel || '-' },
    { label: 'Finished', value: 'Today' },
  ];
}

export interface FinishedViewProps {
  manifest: ReaderManifest;
  stats: FinishedStat[];
  /** The next volume, when the series has one. */
  upNext?: { title: string; coverUrl?: string | null | undefined } | undefined;
  onStartNext?: (() => void) | undefined;
  onStartOver: () => void;
  onBackToSeries: () => void;
}

/**
 * The Finished screen (mock "finished"): the cover with a check badge, a
 * Finished eyebrow, the title, four stats, an Up next card when the series
 * continues, Back to series, and Start over (only without Up next).
 */
export function FinishedView({
  manifest,
  stats,
  upNext,
  onStartNext,
  onStartOver,
  onBackToSeries,
}: FinishedViewProps) {
  const t = useTokens();
  const { palette } = useReaderTheme();
  const insets = useSafeAreaInsets();
  const { isTablet, twoPane } = useLayout();
  const side = isTablet && twoPane;
  const cover = useCoverSource(manifest.coverUrl);
  const nextCover = useCoverSource(upNext?.coverUrl ?? manifest.coverUrl);
  const type = mobileTypeOf(manifest.contentType);

  // Badge pop (numeric transforms only).
  const pop = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(pop, { toValue: 1, useNativeDriver: true, friction: 5 }).start();
  }, [pop]);
  const scale = pop.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] });

  const outlineBtn = {
    height: 52,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.line2,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  };

  return (
    <ScrollView
      testID="reader-finished"
      style={{ flex: 1, backgroundColor: palette.page }}
      contentContainerStyle={{
        paddingTop: insets.top,
        paddingBottom: Math.max(insets.bottom, 16) + 8,
        paddingHorizontal: isTablet ? 32 : 24,
        ...(isTablet ? { flexGrow: 1, justifyContent: 'center', alignItems: 'center' } : null),
      }}
    >
      {/* Tablets: cover beside the content (landscape) or above it, max 880 wide. */}
      <View
        style={
          isTablet
            ? {
                width: '100%',
                maxWidth: 880,
                flexDirection: side ? 'row' : 'column',
                alignItems: 'center',
                gap: 40,
              }
            : undefined
        }
      >
        <View
          style={{ alignSelf: 'center', width: isTablet ? 180 : 120, marginTop: isTablet ? 0 : 32 }}
        >
          <Cover uri={cover?.uri ?? null} title={manifest.title} type={type} radius={12} />
          <Animated.View
            style={{
              position: 'absolute',
              right: -12,
              bottom: -12,
              width: 44,
              height: 44,
              borderRadius: 22,
              borderWidth: 4,
              borderColor: palette.page,
              backgroundColor: t.ok,
              alignItems: 'center',
              justifyContent: 'center',
              transform: [{ scale }],
            }}
          >
            <Check size={22} color={t.statusFg} strokeWidth={3} />
          </Animated.View>
        </View>

        <View style={side ? { flex: 1, minWidth: 0 } : isTablet ? { width: '100%' } : undefined}>
          <View style={{ marginTop: 24, alignItems: side ? 'flex-start' : 'center' }}>
            <Text style={[text.eyebrow, { color: t.ok }]}>Finished</Text>
            <Text
              style={{
                marginTop: 4,
                textAlign: side ? 'left' : 'center',
                fontFamily: fonts.display.semibold,
                fontSize: 26,
                lineHeight: 32,
                color: palette.ink,
              }}
            >
              {manifest.volumeLabel
                ? `${manifest.title} · ${manifest.volumeLabel}`
                : manifest.title}
            </Text>
          </View>

          <View style={{ marginTop: 24, flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {stats.map((s) => (
              <View
                key={s.label}
                testID={`reader-finished-stat-${s.label.toLowerCase().replace(/\s+/g, '-')}`}
                style={{
                  ...(isTablet ? { flexBasis: '23%', flexGrow: 1 } : { width: '48.5%' }),
                  borderRadius: 16,
                  padding: 12,
                  backgroundColor: palette.chrome2,
                }}
              >
                <Text style={[text.eyebrow, { fontSize: 10, color: palette.inkSoft }]}>
                  {s.label}
                </Text>
                <Text
                  style={{
                    marginTop: 4,
                    fontFamily: fonts.display.semibold,
                    fontSize: 20,
                    color: palette.ink,
                  }}
                >
                  {s.value}
                </Text>
              </View>
            ))}
          </View>

          {upNext && onStartNext ? (
            <Pressable
              testID="reader-finished-next"
              accessibilityRole="button"
              accessibilityLabel={`Up next: ${upNext.title}. Start`}
              onPress={onStartNext}
              style={({ pressed }) => ({
                marginTop: 20,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                borderRadius: 16,
                padding: 12,
                backgroundColor: t.primary,
                opacity: pressed ? 0.85 : 1,
              })}
            >
              <View style={{ width: 44, height: 64 }}>
                <Cover uri={nextCover?.uri ?? null} title="" type={type} radius={6} size="sm" />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[text.eyebrow, { fontSize: 11, color: t.primaryFg, opacity: 0.8 }]}>
                  Up next
                </Text>
                <Text
                  numberOfLines={2}
                  style={{ fontFamily: fonts.sans.semibold, fontSize: 16, color: t.primaryFg }}
                >
                  {upNext.title}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingRight: 4 }}>
                <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 15, color: t.primaryFg }}>
                  Start
                </Text>
                <ChevronRight size={16} color={t.primaryFg} />
              </View>
            </Pressable>
          ) : null}

          <View style={{ marginTop: 12, flexDirection: 'row', gap: 10, paddingBottom: 24 }}>
            <Pressable
              testID="reader-finished-back"
              accessibilityRole="button"
              onPress={onBackToSeries}
              style={[outlineBtn, { flex: 1 }]}
            >
              <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 15, color: palette.ink }}>
                Back to series
              </Text>
            </Pressable>
            {!(upNext && onStartNext) ? (
              <Pressable
                testID="reader-finished-start-over"
                accessibilityRole="button"
                onPress={onStartOver}
                style={[outlineBtn, { flex: 1 }]}
              >
                <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 15, color: palette.ink }}>
                  Start over
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      </View>
    </ScrollView>
  );
}
