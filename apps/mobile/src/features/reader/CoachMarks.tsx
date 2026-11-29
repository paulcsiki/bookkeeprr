import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { withAlpha } from '@/theme/color';
import { READER_DIM_OVERLAY } from '@/theme/reader-themes';
import { useReaderTheme } from './ReaderThemeContext';
import { loadReaderSettings, saveReaderSettings } from './lib/reader-settings';

/**
 * Whether the first-run reading hints still show. Stored once per device (the
 * comics settings bundle) after the first page turn or a dismiss. Starts
 * hidden until storage answers, so returning readers never see a flash.
 */
export function useCoachMarks() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void loadReaderSettings('comics').then((s) => {
      if (!cancelled) setShow(s.coachSeen !== true);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  const dismiss = useCallback(() => {
    setShow((was) => {
      if (was) saveReaderSettings('comics', { coachSeen: true });
      return false;
    });
  }, []);
  return { show, dismiss };
}

/** One pulsing hint pill. */
function Hint({ label, testID }: { label: string; testID: string }) {
  const t = useTokens();
  const pulse = useRef(new Animated.Value(0.55)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 800, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.55, duration: 800, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  return (
    <Animated.View
      testID={testID}
      style={{
        opacity: pulse,
        borderRadius: 999,
        paddingHorizontal: 10,
        paddingVertical: 6,
        backgroundColor: withAlpha(READER_DIM_OVERLAY, 0.72),
      }}
    >
      <Text
        style={{
          fontFamily: fonts.mono.medium,
          fontSize: 11,
          letterSpacing: 1.3,
          textTransform: 'uppercase',
          color: t.switchThumb,
        }}
      >
        {label}
      </Text>
    </Animated.View>
  );
}

/**
 * First-run hints over a paged comic (mock `.coach`): which side turns the page
 * (direction aware) and that the middle opens the menu. Touches pass through.
 */
export function CoachMarks({ rtl }: { rtl: boolean }) {
  return (
    <View
      testID="reader-coach"
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        top: '40%',
        zIndex: 15,
        flexDirection: 'row',
        justifyContent: 'space-between',
        paddingHorizontal: 12,
      }}
    >
      <Hint testID="reader-coach-left" label={rtl ? 'Next ‹' : '‹ Back'} />
      <Hint testID="reader-coach-middle" label="Menu" />
      <Hint testID="reader-coach-right" label={rtl ? '› Back' : 'Next ›'} />
    </View>
  );
}

/** "Tap the middle to show controls" pill shown while the bars are hidden. */
export function ShowControlsHint({ onPress }: { onPress: () => void }) {
  const { palette } = useReaderTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        top: insets.top + 4,
        left: 0,
        right: 0,
        alignItems: 'center',
        zIndex: 20,
      }}
    >
      <Pressable
        testID="reader-show-controls-hint"
        accessibilityRole="button"
        accessibilityLabel="Show controls"
        onPress={onPress}
        style={{
          borderRadius: 999,
          paddingHorizontal: 12,
          paddingVertical: 4,
          backgroundColor: palette.chrome2,
        }}
      >
        <Text style={{ fontFamily: fonts.mono.regular, fontSize: 10.5, color: palette.inkSoft }}>
          Tap the middle to show controls
        </Text>
      </Pressable>
    </View>
  );
}
