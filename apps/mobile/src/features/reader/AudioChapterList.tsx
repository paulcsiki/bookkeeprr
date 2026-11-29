import { useRef } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { BookmarkCheck, Check, Pause, Play } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { withAlpha } from '@/theme/color';
import { fonts } from '@/theme/typography';
import { useReaderTheme } from './ReaderThemeContext';
import type { ContentsRow } from './ContentsSheet';

/**
 * The audiobook's always-visible chapter list (tablet design `AudioView`, the
 * trailing side of the split or below the controls in portrait): a titled
 * panel, one row per chapter with its play-state circle and time, the current
 * chapter highlighted and (when asked) kept in view. A Bookmarks button opens
 * the bookmarks panel, since the player has no top-bar Contents button.
 * testIDs: `reader-audio-chapters`, `reader-toc-item-<i>`, `reader-toc-btn`.
 */
export function AudioChapterList({
  rows,
  playing,
  followCurrent,
  timeLeft,
  bookmarkCount,
  onJump,
  onBookmarks,
}: {
  rows: ContentsRow[];
  playing: boolean;
  followCurrent: boolean;
  /** "1h 5m left at 1.2x". */
  timeLeft: string;
  bookmarkCount: number;
  onJump: (index: number) => void;
  onBookmarks: () => void;
}) {
  const t = useTokens();
  const { palette } = useReaderTheme();
  const scroll = useRef<ScrollView>(null);
  return (
    <View
      testID="reader-audio-chapters"
      style={{
        flex: 1,
        minHeight: 0,
        overflow: 'hidden',
        borderRadius: 24,
        borderWidth: 1,
        borderColor: palette.line,
        backgroundColor: withAlpha(palette.chrome, 0.8),
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          paddingHorizontal: 20,
          paddingVertical: 14,
          borderBottomWidth: 1,
          borderBottomColor: palette.line,
        }}
      >
        <Text
          style={{ flex: 1, fontFamily: fonts.sans.semibold, fontSize: 15, color: palette.ink }}
        >
          {'Chapters '}
          <Text style={{ fontFamily: fonts.mono.regular, fontSize: 12, color: palette.inkSoft }}>
            {`· ${rows.length}`}
          </Text>
        </Text>
        <Text style={{ fontFamily: fonts.mono.regular, fontSize: 12, color: palette.inkSoft }}>
          {timeLeft}
        </Text>
        <Pressable
          testID="reader-toc-btn"
          accessibilityRole="button"
          accessibilityLabel={`Bookmarks, ${bookmarkCount}`}
          onPress={onBookmarks}
          style={({ pressed }) => ({
            height: 32,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            paddingHorizontal: 10,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: palette.line2,
            backgroundColor: pressed ? palette.chrome2 : undefined,
          })}
        >
          <BookmarkCheck size={14} color={palette.ink} />
          <Text style={{ fontFamily: fonts.mono.medium, fontSize: 12, color: palette.ink }}>
            {bookmarkCount}
          </Text>
        </Pressable>
      </View>
      <ScrollView
        ref={scroll}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: 8, paddingVertical: 4 }}
      >
        {rows.map((r, i) => {
          const current = r.state === 'current';
          const past = r.state === 'past';
          return (
            <Pressable
              key={i}
              testID={`reader-toc-item-${i}`}
              accessibilityRole="button"
              accessibilityState={{ selected: current }}
              onLayout={
                current && followCurrent
                  ? (e) =>
                      scroll.current?.scrollTo({
                        y: Math.max(0, e.nativeEvent.layout.y - 120),
                        animated: true,
                      })
                  : undefined
              }
              onPress={() => onJump(i)}
              style={({ pressed }) => ({
                minHeight: 52,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                paddingHorizontal: 12,
                borderRadius: 12,
                backgroundColor: current || pressed ? palette.chrome2 : undefined,
              })}
            >
              <View
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 16,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: current ? palette.accent : undefined,
                }}
              >
                {current ? (
                  playing ? (
                    <Pause size={14} color={t.primaryFg} fill={t.primaryFg} />
                  ) : (
                    <Play size={14} color={t.primaryFg} fill={t.primaryFg} />
                  )
                ) : past ? (
                  <Check size={14} color={palette.accent} strokeWidth={3} />
                ) : (
                  <Text
                    style={{ fontFamily: fonts.mono.regular, fontSize: 12, color: palette.inkSoft }}
                  >
                    {i + 1}
                  </Text>
                )}
              </View>
              <Text
                numberOfLines={1}
                style={{
                  flex: 1,
                  fontFamily: current ? fonts.sans.semibold : fonts.sans.regular,
                  fontSize: 15,
                  color: current ? palette.accent : palette.ink,
                }}
              >
                {r.label}
              </Text>
              {r.detail ? (
                <Text
                  style={{ fontFamily: fonts.mono.regular, fontSize: 12, color: palette.inkSoft }}
                >
                  {r.detail}
                </Text>
              ) : null}
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}
