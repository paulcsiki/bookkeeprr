import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  type MutableRefObject,
  type ReactNode,
} from 'react';
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent } from 'react-native';

/**
 * Where the user is in the Library: the open group, whether the filter sheet is
 * open and how far the page is scrolled. The phone and tablet Library bodies are
 * different trees, so a fold remounts the body; this lives above the swap
 * (`LibraryHome` wraps both) and lets the new body pick up where the old one was.
 * Refs, not state: nothing here re-renders anything.
 */
export interface LibraryPlace {
  path: MutableRefObject<number | null>;
  filterOpen: MutableRefObject<boolean>;
  /** 0..1 of the scrollable height. */
  scrollFrac: MutableRefObject<number>;
  /** The key of the first visible series (null at the top): restores a fold by series. */
  topKey: MutableRefObject<string | null>;
}

function makePlace(): LibraryPlace {
  return {
    path: { current: null },
    filterOpen: { current: false },
    scrollFrac: { current: 0 },
    topKey: { current: null },
  };
}

const PlaceContext = createContext<LibraryPlace | null>(null);

export function LibraryPlaceProvider({ children }: { children: ReactNode }) {
  const place = useRef<LibraryPlace>(makePlace());
  return <PlaceContext.Provider value={place.current}>{children}</PlaceContext.Provider>;
}

/** The shared place; a private one when the screen is rendered without the provider. */
export function useLibraryPlace(): LibraryPlace {
  const shared = useContext(PlaceContext);
  const own = useRef<LibraryPlace | null>(null);
  if (shared) return shared;
  if (!own.current) own.current = makePlace();
  return own.current;
}

/** How far through the scrollable height an offset is (0 when nothing scrolls). */
export function scrollFraction(y: number, contentH: number, viewH: number): number {
  const max = contentH - viewH;
  if (max <= 0) return 0;
  return Math.min(1, Math.max(0, y / max));
}

/** The offset a fraction maps to in a container of another size. */
export function offsetForFraction(frac: number, contentH: number, viewH: number): number {
  const max = contentH - viewH;
  if (max <= 0) return 0;
  return Math.round(Math.min(1, Math.max(0, frac)) * max);
}

interface Scrollable {
  scrollTo: (o: { y: number; animated: boolean }) => void;
}

/**
 * Records the scroll fraction into the place and, on the first measurement that
 * has something to scroll, restores the fraction left by the previous body.
 * Wire `onScrollEvent`, `onContentSizeChange` and `onViewLayout` into the ScrollView.
 */
export function useScrollPlace(
  place: LibraryPlace,
  scrollRef: MutableRefObject<Scrollable | null>,
) {
  const metrics = useRef({ content: 0, view: 0 });
  // Nothing to restore when the previous body was at the top, or when the list
  // puts a series back by key (a fraction of an estimated height lands near it).
  const restored = useRef(place.scrollFrac.current === 0 || place.topKey.current !== null);
  const tryRestore = useCallback(() => {
    if (restored.current) return;
    const { content, view } = metrics.current;
    // Both measured, and something to scroll (the view reports after its content).
    if (view <= 0 || content - view <= 0) return;
    restored.current = true;
    scrollRef.current?.scrollTo({
      y: offsetForFraction(place.scrollFrac.current, content, view),
      animated: false,
    });
  }, [place, scrollRef]);
  return useMemo(
    () => ({
      /** Restore the saved fraction now (a saved series could not be placed). */
      restoreFraction: () => {
        restored.current = false;
        tryRestore();
      },
      onContentSizeChange: (_w: number, h: number) => {
        metrics.current.content = h;
        tryRestore();
      },
      onViewLayout: (e: LayoutChangeEvent) => {
        metrics.current.view = e.nativeEvent.layout.height;
        tryRestore();
      },
      onScrollEvent: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
        // The restore's own scroll event must not overwrite the fraction early.
        if (!restored.current) return;
        place.scrollFrac.current = scrollFraction(
          e.nativeEvent.contentOffset.y,
          metrics.current.content,
          metrics.current.view,
        );
      },
    }),
    [place, tryRestore],
  );
}
