import { useEffect, useRef } from 'react';

/** How long a window size must hold still before the chapter is laid out again. */
export const RESIZE_REINJECT_MS = 150;

/**
 * Runs `reinject` (debounced) when the window size changes after the first
 * render. The paged EPUB geometry (column width, body height, page step) is
 * computed from the WebView's size at injection time, so a resize that keeps
 * the column count (iPad Split View or Stage Manager drag, Android split
 * screen) would otherwise leave the old geometry while page turns use the new
 * width. Skipped until the document has loaded.
 */
export function useResizeReinject(
  width: number,
  height: number,
  isLoaded: () => boolean,
  reinject: () => void,
): void {
  const first = useRef({ width, height });
  const reinjectRef = useRef(reinject);
  reinjectRef.current = reinject;
  const loadedRef = useRef(isLoaded);
  loadedRef.current = isLoaded;
  useEffect(() => {
    if (first.current.width === width && first.current.height === height) return;
    first.current = { width, height };
    const timer = setTimeout(() => {
      if (loadedRef.current()) reinjectRef.current();
    }, RESIZE_REINJECT_MS);
    return () => clearTimeout(timer);
  }, [width, height]);
}
