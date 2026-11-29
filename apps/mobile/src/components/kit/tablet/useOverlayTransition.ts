import { useEffect, useRef, useState } from 'react';
import { Animated, Easing } from 'react-native';

/**
 * Mount / unmount with an enter and an exit animation, for tablet overlays
 * (form sheet, side sheet, popover, menu, dialog). `progress` runs 0 -> 1 on
 * open and 1 -> 0 on close; the overlay unmounts once the exit has finished.
 * Reopening mid-exit restarts the enter instead of unmounting.
 */
export function useOverlayTransition(open: boolean, inMs = 240, outMs = 180) {
  const [mounted, setMounted] = useState(open);
  const progress = useRef(new Animated.Value(open ? 1 : 0)).current;
  const mountedRef = useRef(mounted);
  mountedRef.current = mounted;

  useEffect(() => {
    if (open) {
      setMounted(true);
      Animated.timing(progress, {
        toValue: 1,
        duration: inMs,
        easing: Easing.bezier(0.2, 0.8, 0.2, 1),
        useNativeDriver: true,
      }).start();
      return;
    }
    if (!mountedRef.current) return;
    Animated.timing(progress, {
      toValue: 0,
      duration: outMs,
      easing: Easing.bezier(0.4, 0, 1, 1),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) setMounted(false);
    });
  }, [open, progress, inMs, outMs]);

  return { mounted, progress };
}
