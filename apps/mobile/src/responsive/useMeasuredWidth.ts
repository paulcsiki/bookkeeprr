import { useCallback, useState } from 'react';
import { useWindowDimensions, type LayoutChangeEvent } from 'react-native';

/**
 * The measured width of a container (the tablet "container query"): spread
 * `onLayout` on the element, read `width`. Until the first layout it is
 * `fallback(windowWidth)`, so the first paint and tests that never fire a
 * layout event still get a sensible width.
 */
export function useMeasuredWidth(fallback: (windowWidth: number) => number = (w) => w): {
  width: number;
  onLayout: (e: LayoutChangeEvent) => void;
} {
  const win = useWindowDimensions();
  const [measured, setMeasured] = useState<number | null>(null);
  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const w = Math.round(e.nativeEvent.layout.width);
    setMeasured((prev) => (prev === w ? prev : w));
  }, []);
  return { width: measured ?? fallback(win.width), onLayout };
}
