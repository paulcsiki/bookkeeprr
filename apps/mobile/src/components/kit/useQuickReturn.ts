import { useCallback, useEffect, useRef } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import {
  runOnJS,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

/** Scroll distance in one event that flips the bar (hysteresis against jitter). */
export const QUICK_RETURN_STEP = 6;
/** The bar never hides above this offset (it is part of the page there). */
export const QUICK_RETURN_MIN_Y = 8;

/**
 * Quick-return decision: hidden after scrolling down, shown again on any
 * upward scroll or back at the top. Pure and a worklet, so it runs on the UI
 * thread and in Jest.
 */
export function quickReturnHidden(hidden: boolean, dy: number, y: number): boolean {
  'worklet';
  if (y <= QUICK_RETURN_MIN_Y) return false;
  if (dy >= QUICK_RETURN_STEP) return true;
  if (dy <= -QUICK_RETURN_STEP) return false;
  return hidden;
}

type JsScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => void;

/**
 * A pinned bar that hides on scroll down and returns on scroll up. Attach
 * `scrollHandler` to an `Animated.ScrollView` (or `onScrollJs` to a plain `onScroll`) and `barStyle` to the bar. The
 * handler runs on the UI thread and forwards each event to `onScroll` on the
 * JS thread, so a screen's existing scroll logic keeps working. Only a numeric
 * translateY is animated (never string layout values). `hideBy` is how far the
 * bar travels (its height plus whatever sits above it).
 */
export function useQuickReturn(enabled: boolean, hideBy: number, onScroll?: JsScroll) {
  const translate = useSharedValue(0);
  const hidden = useSharedValue(false);
  const lastY = useSharedValue(0);
  const on = useSharedValue(enabled);
  const by = useSharedValue(hideBy);
  const latest = useRef(onScroll);
  latest.current = onScroll;
  const forward = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    latest.current?.(e);
  }, []);

  useEffect(() => {
    on.value = enabled;
    by.value = hideBy;
    if (!enabled) {
      hidden.value = false;
      translate.value = 0;
    } else if (hidden.value) {
      translate.value = -hideBy;
    }
  }, [enabled, hideBy, on, by, hidden, translate]);

  const scrollHandler = useAnimatedScrollHandler({
    onScroll: (e) => {
      const y = e.contentOffset.y;
      if (on.value) {
        const next = quickReturnHidden(hidden.value, y - lastY.value, y);
        if (next !== hidden.value) {
          hidden.value = next;
          translate.value = withTiming(next ? -by.value : 0, { duration: 180 });
        }
      }
      lastY.value = y;
      runOnJS(forward)({
        nativeEvent: {
          contentOffset: e.contentOffset,
          contentSize: e.contentSize,
          layoutMeasurement: e.layoutMeasurement,
        },
      } as NativeSyntheticEvent<NativeScrollEvent>);
    },
  });

  // The same decision for a list that cannot take a worklet handler (FlashList
  // composes its own `onScroll`): a plain JS callback that drives the same values.
  const onScrollJs = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const y = e.nativeEvent.contentOffset.y;
      if (on.value) {
        const next = quickReturnHidden(hidden.value, y - lastY.value, y);
        if (next !== hidden.value) {
          hidden.value = next;
          translate.value = withTiming(next ? -by.value : 0, { duration: 180 });
        }
      }
      lastY.value = y;
      latest.current?.(e);
    },
    [on, hidden, translate, by, lastY],
  );

  const barStyle = useAnimatedStyle(() => ({ transform: [{ translateY: translate.value }] }));
  return { scrollHandler, onScrollJs, barStyle };
}
