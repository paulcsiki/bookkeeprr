import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, PanResponder, Pressable, Text, View } from 'react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { useKitPlatform } from './platform';

const REVEAL = 88;

/**
 * Swipe-to-remove row (mock `SwipeRow`).
 * iOS: swipe left reveals a red action (88px); swiping past 60% of the width
 *   commits it (Mail / Files pattern). Tapping the revealed action commits too.
 * Android: no swipe; a long press calls `onLongPress` (enter selection mode or
 *   open the item's actions), the Pixel pattern.
 * `collapse` (default true) animates the row's height away before `onRemove`.
 * testIDs: `${testID}`, `${testID}-action` (iOS).
 */
export function SwipeRow({
  children,
  onRemove,
  label = 'Remove',
  onLongPress,
  disabled,
  collapse = true,
  testID = 'swipe-row',
}: {
  children: ReactNode;
  onRemove: () => void;
  label?: string | undefined;
  onLongPress?: (() => void) | undefined;
  disabled?: boolean | undefined;
  collapse?: boolean | undefined;
  testID?: string | undefined;
}) {
  const t = useTokens();
  const ios = useKitPlatform() === 'ios';
  const dx = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(1)).current;
  const width = useRef(360);
  const base = useRef(0);
  const [gone, setGone] = useState(false);
  const removeRef = useRef(onRemove);
  removeRef.current = onRemove;
  // The PanResponder is built once, so it reads `disabled` through a ref.
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;

  const settle = (to: number) => {
    base.current = to;
    Animated.spring(dx, { toValue: to, useNativeDriver: true, bounciness: 0 }).start();
  };
  // A remove that has started but not yet called onRemove. Guards a double
  // tap, and lets an unmount mid-collapse still finish the remove.
  const committing = useRef(false);
  const removed = useRef(false);
  const remove = () => {
    if (removed.current) return;
    removed.current = true;
    committing.current = false;
    removeRef.current();
  };
  const commit = () => {
    if (disabledRef.current || committing.current || removed.current) return;
    if (!collapse) {
      settle(0);
      remove();
      return;
    }
    committing.current = true;
    Animated.parallel([
      Animated.timing(dx, { toValue: -width.current, duration: 200, useNativeDriver: true }),
      Animated.timing(fade, { toValue: 0, duration: 200, useNativeDriver: true }),
    ]).start(({ finished }) => {
      // Cut short (the row turned disabled mid-collapse): keep the row.
      if (!finished || disabledRef.current || !committing.current) return;
      setGone(true);
      remove();
    });
  };
  const commitRef = useRef(commit);
  commitRef.current = commit;

  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) =>
        !disabledRef.current && Math.abs(g.dx) > 6 && Math.abs(g.dx) > Math.abs(g.dy),
      onPanResponderMove: (_e, g) => {
        if (!disabledRef.current) dx.setValue(Math.min(0, base.current + g.dx));
      },
      onPanResponderRelease: (_e, g) => {
        if (disabledRef.current) {
          settle(0);
          return;
        }
        const x = Math.min(0, base.current + g.dx);
        if (x < -width.current * 0.6) commitRef.current();
        else if (x < -REVEAL / 2) settle(-REVEAL);
        else settle(0);
      },
      onPanResponderTerminate: () => settle(0),
    }),
  ).current;

  // Turning disabled on (e.g. a download moving to importing) closes an open
  // or half-dragged row.
  useEffect(() => {
    if (!disabled) return;
    base.current = 0;
    committing.current = false;
    // Also stops a running collapse, whose callback then sees finished=false.
    Animated.spring(dx, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start();
    Animated.timing(fade, { toValue: 1, duration: 120, useNativeDriver: true }).start();
  }, [disabled, dx, fade]);

  // Unmounted mid-collapse (e.g. the list dropped the row): the user asked
  // for the remove, so still make it.
  useEffect(
    () => () => {
      if (committing.current) remove();
    },
    [],
  );

  if (gone) return null;

  if (!ios) {
    return (
      <Pressable
        testID={testID}
        onLongPress={disabled ? undefined : onLongPress}
        delayLongPress={500}
        style={{ backgroundColor: t.surface }}
      >
        {children}
      </Pressable>
    );
  }

  return (
    <Animated.View
      testID={testID}
      onLayout={(e) => {
        width.current = e.nativeEvent.layout.width;
      }}
      style={{ overflow: 'hidden', opacity: fade }}
    >
      {disabled ? null : (
        <View
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            right: 0,
            width: REVEAL,
            backgroundColor: t.err,
          }}
        >
          <Pressable
            testID={`${testID}-action`}
            accessibilityRole="button"
            accessibilityLabel={label}
            onPress={commit}
            style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 14, color: t.statusFg }}>
              {label}
            </Text>
          </Pressable>
        </View>
      )}
      <Animated.View
        {...pan.panHandlers}
        style={{ backgroundColor: t.surface, transform: [{ translateX: dx }] }}
      >
        {children}
      </Animated.View>
    </Animated.View>
  );
}
