import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, View, Text, Pressable, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  ChevronLeft,
  List,
  Type,
  type LucideIcon,
} from 'lucide-react-native';
import { useKitPlatform } from '@/components/kit';
import { useLayout } from '@/responsive/useLayout';
import { fonts } from '@/theme/typography';
import { withAlpha } from '@/theme/color';
import { useReaderTheme } from './ReaderThemeContext';
import { SaveDot, type SaveState } from './SaveDot';

/** A 44px round chrome button tinted from the reader palette (mock `RIcon`). */
export function ReaderIconButton({
  Icon,
  onPress,
  label,
  testID,
  on,
  disabled,
}: {
  Icon: LucideIcon;
  onPress?: (() => void) | undefined;
  label: string;
  testID?: string | undefined;
  on?: boolean | undefined;
  disabled?: boolean | undefined;
}) {
  const { palette } = useReaderTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, selected: !!on }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        width: 44,
        height: 44,
        borderRadius: 22,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed ? palette.chrome2 : undefined,
        opacity: disabled ? 0.35 : 1,
      })}
    >
      <Icon size={21} color={on ? palette.accent : palette.ink} strokeWidth={1.9} />
    </Pressable>
  );
}

/** The comics mode chip in the bottom bar (`R→L · Single`); opens Display. */
export function ModeChip({ label, onPress }: { label: string; onPress?: () => void }) {
  const { palette } = useReaderTheme();
  return (
    <Pressable
      testID="reader-mode-chip"
      accessibilityRole="button"
      accessibilityLabel={`Reading mode ${label}. Change in display settings`}
      onPress={onPress}
      style={{
        height: 32,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: palette.line2,
        paddingHorizontal: 12,
        justifyContent: 'center',
      }}
    >
      <Text
        style={{
          fontFamily: fonts.mono.medium,
          fontSize: 11,
          letterSpacing: 0.9,
          textTransform: 'uppercase',
          color: palette.inkSoft,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export interface ReaderChromeProps {
  /** Bars visible (tap the middle of the page to toggle). */
  show: boolean;
  title: string;
  /** Secondary line: chapter or volume. Facts, rendered mono. */
  subtitle?: string | undefined;
  save: SaveState;
  onSaveInfo?: (() => void) | undefined;
  onBack: () => void;
  /** The position rail, rendered at the top of the bottom bar. */
  rail?: ReactNode;
  onContents?: (() => void) | undefined;
  bookmarked?: boolean | undefined;
  onBookmark?: (() => void) | undefined;
  onDisplay?: (() => void) | undefined;
  /** Middle of the action row: the comics mode chip or the text percent. */
  center?: ReactNode;
}

/**
 * The paged readers' chrome (mock `Chrome`). Top bar: back (iOS chevron,
 * Android arrow), centred title + mono subtitle, the save indicator. Bottom
 * bar: the rail, then the thumb-reach actions: Contents, mode chip, Bookmark,
 * Display. Both bars float over the page on the translucent reader chrome
 * colour and slide out of view (numeric translateY only) when hidden.
 *
 * Tablet and unfolded screens (spec: 2026-11-23-tablet-reader-activity-design.md)
 * move the actions to the top bar (back + Contents leading, the save icon,
 * Bookmark and Display trailing); the bottom bar is the position rail with the
 * mode chip / percent beside it.
 */
export function ReaderChrome({
  show,
  title,
  subtitle,
  save,
  onSaveInfo,
  onBack,
  rail,
  onContents,
  bookmarked,
  onBookmark,
  onDisplay,
  center,
}: ReaderChromeProps) {
  const { palette } = useReaderTheme();
  const insets = useSafeAreaInsets();
  const android = useKitPlatform() === 'android';
  const { isTablet } = useLayout();
  const [topH, setTopH] = useState(120);
  const [bottomH, setBottomH] = useState(160);
  const topY = useRef(new Animated.Value(0)).current;
  const bottomY = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(topY, { toValue: show ? 0 : -topH, duration: 200, useNativeDriver: true }),
      Animated.timing(bottomY, {
        toValue: show ? 0 : bottomH,
        duration: 200,
        useNativeDriver: true,
      }),
    ]).start();
  }, [show, topH, bottomH, topY, bottomY]);

  const surface = withAlpha(palette.chrome, 0.94);
  const onTopLayout = (e: LayoutChangeEvent) => setTopH(e.nativeEvent.layout.height);
  const onBottomLayout = (e: LayoutChangeEvent) => setBottomH(e.nativeEvent.layout.height);

  if (isTablet) {
    return (
      <>
        <Animated.View
          testID="reader-chrome-top"
          onLayout={onTopLayout}
          pointerEvents={show ? 'auto' : 'none'}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            zIndex: 20,
            paddingTop: insets.top,
            height: 76 + insets.top,
            paddingHorizontal: 12,
            backgroundColor: surface,
            borderBottomWidth: 1,
            borderBottomColor: palette.line,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            transform: [{ translateY: topY }],
          }}
        >
          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <ReaderIconButton
              testID="reader-back"
              Icon={android ? ArrowLeft : ChevronLeft}
              onPress={onBack}
              label="Back to series"
            />
            <ReaderIconButton
              testID="reader-toc-btn"
              Icon={List}
              onPress={onContents}
              disabled={!onContents}
              label="Contents and bookmarks"
            />
          </View>
          <View style={{ flexShrink: 1, maxWidth: 520, minWidth: 0 }}>
            <Text
              numberOfLines={1}
              style={{
                fontFamily: fonts.sans.semibold,
                fontSize: 15,
                lineHeight: 20,
                textAlign: 'center',
                color: palette.ink,
              }}
            >
              {title}
            </Text>
            {subtitle ? (
              <Text
                testID="reader-subtitle"
                numberOfLines={1}
                style={{
                  fontFamily: fonts.mono.regular,
                  fontSize: 11.5,
                  lineHeight: 15,
                  textAlign: 'center',
                  color: palette.inkSoft,
                }}
              >
                {subtitle}
              </Text>
            ) : null}
          </View>
          <View
            style={{
              flex: 1,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'flex-end',
              gap: 4,
            }}
          >
            <View style={{ width: 44, alignItems: 'center' }}>
              <SaveDot state={save} onPress={onSaveInfo} />
            </View>
            <ReaderIconButton
              testID="reader-bookmark-btn"
              Icon={bookmarked ? BookmarkCheck : Bookmark}
              on={bookmarked}
              onPress={onBookmark}
              disabled={!onBookmark}
              label={bookmarked ? 'Remove bookmark' : 'Bookmark this page'}
            />
            <ReaderIconButton
              testID="reader-settings-btn"
              Icon={Type}
              onPress={onDisplay}
              disabled={!onDisplay}
              label="Display settings"
            />
          </View>
        </Animated.View>

        <Animated.View
          testID="reader-chrome-bottom"
          onLayout={onBottomLayout}
          pointerEvents={show ? 'auto' : 'none'}
          style={{
            position: 'absolute',
            bottom: 0,
            left: 0,
            right: 0,
            zIndex: 20,
            backgroundColor: surface,
            borderTopWidth: 1,
            borderTopColor: palette.line,
            paddingBottom: Math.max(insets.bottom, 16),
            paddingTop: 12,
            transform: [{ translateY: bottomY }],
          }}
        >
          <View
            style={{
              width: '100%',
              maxWidth: 980,
              alignSelf: 'center',
              flexDirection: 'row',
              alignItems: 'center',
              gap: 20,
              paddingHorizontal: 24,
            }}
          >
            <View style={{ flex: 1, minWidth: 0 }}>{rail}</View>
            {center}
          </View>
        </Animated.View>
      </>
    );
  }

  return (
    <>
      <Animated.View
        testID="reader-chrome-top"
        onLayout={onTopLayout}
        pointerEvents={show ? 'auto' : 'none'}
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          zIndex: 20,
          paddingTop: insets.top + 4,
          paddingBottom: 8,
          paddingHorizontal: 8,
          backgroundColor: surface,
          borderBottomWidth: 1,
          borderBottomColor: palette.line,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 4,
          transform: [{ translateY: topY }],
        }}
      >
        <ReaderIconButton
          testID="reader-back"
          Icon={android ? ArrowLeft : ChevronLeft}
          onPress={onBack}
          label="Back to series"
        />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            numberOfLines={1}
            style={{
              fontFamily: fonts.sans.semibold,
              fontSize: 15,
              lineHeight: 20,
              textAlign: 'center',
              color: palette.ink,
            }}
          >
            {title}
          </Text>
          {subtitle ? (
            <Text
              testID="reader-subtitle"
              numberOfLines={1}
              style={{
                fontFamily: fonts.mono.regular,
                fontSize: 11,
                lineHeight: 15,
                textAlign: 'center',
                color: palette.inkSoft,
              }}
            >
              {subtitle}
            </Text>
          ) : null}
        </View>
        <View style={{ width: 44, alignItems: 'center' }}>
          <SaveDot state={save} onPress={onSaveInfo} />
        </View>
      </Animated.View>

      <Animated.View
        testID="reader-chrome-bottom"
        onLayout={onBottomLayout}
        pointerEvents={show ? 'auto' : 'none'}
        style={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
          zIndex: 20,
          backgroundColor: surface,
          borderTopWidth: 1,
          borderTopColor: palette.line,
          paddingBottom: Math.max(insets.bottom, 8),
          transform: [{ translateY: bottomY }],
        }}
      >
        {rail ? <View style={{ paddingHorizontal: 16, paddingTop: 10 }}>{rail}</View> : null}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: 12,
            paddingTop: 4,
          }}
        >
          <ReaderIconButton
            testID="reader-toc-btn"
            Icon={List}
            onPress={onContents}
            disabled={!onContents}
            label="Contents and bookmarks"
          />
          {center ?? <View />}
          <ReaderIconButton
            testID="reader-bookmark-btn"
            Icon={bookmarked ? BookmarkCheck : Bookmark}
            on={bookmarked}
            onPress={onBookmark}
            disabled={!onBookmark}
            label={bookmarked ? 'Remove bookmark' : 'Bookmark this page'}
          />
          <ReaderIconButton
            testID="reader-settings-btn"
            Icon={Type}
            onPress={onDisplay}
            disabled={!onDisplay}
            label="Display settings"
          />
        </View>
      </Animated.View>
    </>
  );
}
