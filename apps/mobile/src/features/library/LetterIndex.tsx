import { useRef, useState, useSyncExternalStore } from 'react';
import { Text, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';

/** Index letters in A-Z order ('#' = digits and symbols). */
export const INDEX_LETTERS = ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];

/** The letter under a 0-1 fraction of the rail's height. */
export function letterAtFraction(letters: readonly string[], fr: number): string {
  const f = Math.min(1, Math.max(0, fr));
  return letters[Math.min(letters.length - 1, Math.floor(f * letters.length))]!;
}

/**
 * The letter under a touch `y` (in the rail's coordinates), mapped against the
 * letters' own laid-out frame: the letters sit centred in a taller rail, so the
 * rail's full height would pick the wrong letter. Outside the frame clamps to
 * the first or last letter.
 */
export function letterAtOffset(
  letters: readonly string[],
  y: number,
  frame: { y: number; height: number },
): string {
  return letterAtFraction(letters, (y - frame.y) / Math.max(1, frame.height));
}

/** Nearest present letter at or after `from` in rail order, else before it. */
export function nearestPresent(
  letters: readonly string[],
  present: ReadonlySet<string>,
  from: string,
): string | null {
  const i = letters.indexOf(from);
  for (let j = i; j < letters.length; j++) if (present.has(letters[j]!)) return letters[j]!;
  for (let j = i - 1; j >= 0; j--) if (present.has(letters[j]!)) return letters[j]!;
  return null;
}

/** Big centred letter shown while scrubbing the iOS rail. */
function ScrubBubble({ letter }: { letter: string }) {
  const t = useTokens();
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        alignSelf: 'center',
        top: '40%',
        width: 80,
        height: 80,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: t.border,
        backgroundColor: t.surface,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text style={{ fontFamily: fonts.display.semibold, fontSize: 40, color: t.text }}>
        {letter}
      </Text>
    </View>
  );
}

/**
 * iOS section-index rail on the right edge (title sorts): tap or drag over the
 * letters to jump; absent letters are dimmed. VoiceOver: an adjustable control
 * that steps through the present letters.
 */
export function LetterRail({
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
  // The letters column's frame inside the rail (measured on layout).
  const col = useRef({ y: 0, height: 1 });
  const [scrub, setScrub] = useState<string | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const pick = (e: GestureResponderEvent) => {
    const under = letterAtOffset(letters, e.nativeEvent.locationY, col.current);
    // A dimmed (absent) letter snaps to the nearest present one.
    const l = present.has(under) ? under : nearestPresent(letters, present, under);
    if (l === null) return;
    setScrub(l);
    onJump(l);
  };
  const order = letters.filter((l) => present.has(l));
  const step = (dir: 1 | -1) => {
    const i = focus ? order.indexOf(focus) : -1;
    const next = order[Math.min(order.length - 1, Math.max(0, i + dir))];
    if (next) {
      setFocus(next);
      onJump(next);
    }
  };
  return (
    <>
      <View
        testID="library-letter-rail"
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Jump to letter"
        accessibilityValue={{ text: focus ?? order[0] ?? '' }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => step(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderGrant={pick}
        onResponderMove={pick}
        onResponderRelease={() => setScrub(null)}
        onResponderTerminate={() => setScrub(null)}
        style={{
          position: 'absolute',
          right: 2,
          top,
          bottom,
          width: 20,
          justifyContent: 'center',
          alignItems: 'center',
          zIndex: 20,
        }}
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
            <View key={l} pointerEvents="none" style={{ height: 13, justifyContent: 'center' }}>
              <Text
                style={{
                  fontFamily: fonts.mono.medium,
                  fontSize: 10,
                  lineHeight: 12,
                  color: present.has(l) ? t.primary : t.textMuted,
                  opacity: present.has(l) ? 1 : 0.4,
                }}
              >
                {l}
              </Text>
            </View>
          ))}
        </View>
      </View>
      {scrub ? <ScrubBubble letter={scrub} /> : null}
    </>
  );
}

/**
 * Android fast-scroll thumb (title sorts): a thin thumb on the right edge that
 * tracks the scroll position; dragging it scrolls and shows a letter bubble.
 */
/**
 * The scroll position (0-1) outside React state: the scroll handler writes it
 * on every event and only the fast-scroll thumb subscribes, so a fling does
 * not re-render the screen.
 */
export interface FractionStore {
  get: () => number;
  set: (n: number) => void;
  subscribe: (fn: () => void) => () => void;
}
export function createFractionStore(): FractionStore {
  let value = 0;
  const subs = new Set<() => void>();
  return {
    get: () => value,
    set: (n) => {
      if (n === value) return;
      value = n;
      subs.forEach((f) => f());
    },
    subscribe: (fn) => {
      subs.add(fn);
      return () => {
        subs.delete(fn);
      };
    },
  };
}
const NO_SUBSCRIBE = () => () => undefined;

export function FastScroll({
  fraction,
  store,
  letterAt,
  onScrub,
  top,
  bottom,
}: {
  /** 0-1 scroll position (ignored while a `store` is given). */
  fraction: number;
  /** Live 0-1 position: only this thumb re-renders as it changes. */
  store?: FractionStore | undefined;
  /** The index letter of the item at a 0-1 position. */
  letterAt: (fr: number) => string | null;
  onScrub: (fr: number) => void;
  top: number;
  bottom: number;
}) {
  const t = useTokens();
  const h = useRef(1);
  const [scrub, setScrub] = useState<string | null>(null);
  const move = (e: GestureResponderEvent) => {
    const fr = Math.min(1, Math.max(0, e.nativeEvent.locationY / h.current));
    onScrub(fr);
    setScrub(letterAt(fr));
  };
  const live = useSyncExternalStore(
    store ? store.subscribe : NO_SUBSCRIBE,
    store ? store.get : () => fraction,
  );
  const pos = Math.min(1, Math.max(0, live));
  return (
    <View
      testID="library-fast-scroll"
      accessibilityRole="adjustable"
      accessibilityLabel="Fast scroll"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(pos * 100) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) =>
        onScrub(
          Math.min(1, Math.max(0, pos + (e.nativeEvent.actionName === 'increment' ? 0.1 : -0.1))),
        )
      }
      onLayout={(e: LayoutChangeEvent) => {
        h.current = Math.max(1, e.nativeEvent.layout.height);
      }}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderGrant={move}
      onResponderMove={move}
      onResponderRelease={() => setScrub(null)}
      onResponderTerminate={() => setScrub(null)}
      style={{ position: 'absolute', right: 0, top, bottom, width: 32, zIndex: 20 }}
    >
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          right: 4,
          top: `${pos * 100}%`,
          marginTop: -24,
          width: scrub ? 8 : 6,
          height: 48,
          borderRadius: 4,
          backgroundColor: scrub ? t.primary : t.textMuted,
        }}
      />
      {scrub ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            right: 24,
            top: `${pos * 100}%`,
            marginTop: -28,
            width: 56,
            height: 56,
            borderRadius: 28,
            borderBottomRightRadius: 0,
            backgroundColor: t.primary,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text style={{ fontFamily: fonts.display.semibold, fontSize: 26, color: t.primaryFg }}>
            {scrub}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/** Height left for the A-Z track once the pinned bars and the bottom margin are taken. */
export function indexTrackHeight(containerHeight: number, top: number, bottom: number): number {
  return Math.max(0, containerHeight - top - bottom);
}

/** The iOS rail needs about 14 per letter; the Android scroller needs a grabbable strip. */
export function indexTrackFits(trackHeight: number, android: boolean): boolean {
  return trackHeight >= (android ? 120 : INDEX_LETTERS.length * 14);
}
