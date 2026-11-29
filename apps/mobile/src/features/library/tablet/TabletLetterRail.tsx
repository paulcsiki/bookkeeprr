import { useRef, useState } from 'react';
import { Text, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { useKitPlatform } from '@/components/kit';
import { letterAtOffset, nearestPresent } from '../LetterIndex';

const ROW = 17;

/**
 * A-Z jump rail of the tablet Library (design `Jump to letter`): iPad is a
 * section index (plain primary letters), Android an outlined pill with a
 * letter bubble that appears to its leading side while scrubbing. Tap or drag
 * over the letters; absent letters are dimmed and snap to the nearest present
 * one. It floats over the trailing edge of the page (the grid keeps room).
 * testIDs: `library-letter-rail`, `library-letter-rail-letters`,
 * `library-letter-bubble`.
 */
export function TabletLetterRail({
  letters,
  present,
  onJump,
  top,
  bottom,
}: {
  letters: readonly string[];
  present: ReadonlySet<string>;
  onJump: (letter: string) => void;
  top: number;
  bottom: number;
}) {
  const t = useTokens();
  const android = useKitPlatform() === 'android';
  // The letters column's frame inside the rail, measured on layout.
  const col = useRef({ y: 0, height: 1 });
  const [bubble, setBubble] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pick = (e: GestureResponderEvent) => {
    const under = letterAtOffset(letters, e.nativeEvent.locationY, col.current);
    const l = present.has(under) ? under : nearestPresent(letters, present, under);
    if (l === null) return;
    setBubble(l);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setBubble(null), 700);
    onJump(l);
  };
  return (
    <View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        right: 6,
        top,
        bottom,
        width: 32,
        justifyContent: 'center',
        alignItems: 'center',
        zIndex: 20,
      }}
    >
      <View
        testID="library-letter-rail"
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Jump to letter"
        accessibilityValue={{ text: bubble ?? '' }}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderGrant={pick}
        onResponderMove={pick}
        style={
          android
            ? {
                paddingHorizontal: 2,
                paddingVertical: 6,
                borderRadius: 999,
                borderWidth: 1,
                borderColor: t.textMuted,
                backgroundColor: t.elevated,
              }
            : { paddingHorizontal: 2 }
        }
      >
        <View
          testID="library-letter-rail-letters"
          pointerEvents="none"
          onLayout={(e: LayoutChangeEvent) => {
            const { y, height } = e.nativeEvent.layout;
            col.current = { y, height: Math.max(1, height) };
          }}
        >
          {letters.map((l) => (
            <View key={l} style={{ height: ROW, width: 26, justifyContent: 'center' }}>
              <Text
                style={{
                  textAlign: 'center',
                  fontFamily: fonts.mono.medium,
                  fontSize: android ? 10.5 : 11,
                  color: present.has(l) ? (android ? t.text : t.primary) : t.textMuted,
                  opacity: present.has(l) ? 1 : 0.4,
                }}
              >
                {l}
              </Text>
            </View>
          ))}
        </View>
      </View>
      {android && bubble ? (
        <View
          testID="library-letter-bubble"
          pointerEvents="none"
          style={{
            position: 'absolute',
            right: 44,
            width: 48,
            height: 48,
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            borderBottomLeftRadius: 24,
            borderBottomRightRadius: 0,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: t.primary,
          }}
        >
          <Text style={{ fontFamily: fonts.display.medium, fontSize: 22, color: t.primaryFg }}>
            {bubble}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
