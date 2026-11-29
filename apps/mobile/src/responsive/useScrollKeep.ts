import { useCallback, useEffect, useMemo, useRef, type RefObject } from 'react';
import type {
  LayoutChangeEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
  ScrollView,
} from 'react-native';
import { useLayout } from './useLayout';

/** Props a screen spreads onto the scroll view that should keep its place across a fold. */
export interface ScrollKeep {
  ref: RefObject<ScrollView | null>;
  onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => void;
  onLayout: (e: LayoutChangeEvent) => void;
  onContentSizeChange: (w: number, h: number) => void;
}

/**
 * Keeps the reading position when a fold or unfold swaps the layout under a
 * screen. The two layouts have different content heights, so the position is
 * stored as a fraction of the scrollable range and restored once, when the
 * (new) scroll view first reports its content size after the layout class
 * changed. Hold the hook in the component that survives the swap and pass the
 * result to whichever scroll view is mounted. A scroll event at offset 0 while a
 * restore is pending (a fresh scroll view) is ignored.
 */
export function useScrollKeep(): ScrollKeep {
  const cls = useLayout().class;
  const ref = useRef<ScrollView | null>(null);
  const fraction = useRef(0);
  const view = useRef(0);
  const content = useRef(0);
  const pending = useRef(false);
  const seen = useRef(cls);

  useEffect(() => {
    if (seen.current === cls) return;
    seen.current = cls;
    pending.current = fraction.current > 0;
    // The sizes belong to the old scroll view: wait for the new one's report.
    view.current = 0;
    content.current = 0;
  }, [cls]);

  const tryRestore = useCallback(() => {
    if (!pending.current || view.current <= 0 || content.current <= 0) return;
    pending.current = false;
    const range = content.current - view.current;
    if (range <= 0) return;
    ref.current?.scrollTo({ y: Math.round(fraction.current * range), animated: false });
  }, []);

  return useMemo(
    () => ({
      ref,
      onScroll: (e) => {
        const y = e.nativeEvent.contentOffset.y;
        if (pending.current) {
          // A fresh scroll view reports offset 0 before the restore: not the user.
          if (y === 0) return;
          pending.current = false;
        }
        // Sizes unknown (a new scroll view has not reported yet): keep the last fraction.
        if (view.current <= 0 || content.current <= 0) return;
        const range = content.current - view.current;
        fraction.current = range > 0 ? Math.min(1, Math.max(0, y / range)) : 0;
      },
      onLayout: (e) => {
        view.current = e.nativeEvent.layout.height;
        tryRestore();
      },
      onContentSizeChange: (_w, h) => {
        content.current = h;
        tryRestore();
      },
    }),
    [tryRestore],
  );
}
