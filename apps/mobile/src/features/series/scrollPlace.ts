import { useCallback, useEffect, useMemo, useRef } from 'react';
import type {
  LayoutChangeEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
  ScrollView,
} from 'react-native';

/**
 * How far the sections (tabs and what is under them) are scrolled, independent
 * of the container. Phone: one scroll with the hero above the tabs, so the
 * sections scroll is the offset past the top of the tab bar. Unfolded: the
 * sections pane scrolls on its own, so the offset is the scroll itself.
 */
export function bodyScrollOf(split: boolean, y: number, tabTop: number): number {
  return Math.max(0, split ? y : y - tabTop);
}

/** The container offset that shows a given sections scroll. */
export function scrollForBody(split: boolean, body: number, tabTop: number): number {
  if (body <= 0) return 0;
  return split ? body : tabTop + body;
}

/**
 * Carries the sections scroll across a fold: the phone scroll and the unfolded
 * sections pane are different scroll containers sharing one ref, so when `split`
 * changes the new container is scrolled to the same place once it has measured.
 */
export function useSectionsScroll(split: boolean) {
  const ref = useRef<ScrollView | null>(null);
  const state = useRef({ body: 0, tabTop: 0, pending: false, split });
  const apply = useCallback(() => {
    const s = state.current;
    if (!s.pending) return;
    s.pending = false;
    ref.current?.scrollTo({ y: scrollForBody(s.split, s.body, s.tabTop), animated: false });
  }, []);
  useEffect(() => {
    const s = state.current;
    if (s.split === split) return;
    s.split = split;
    // Applied once the new container reports its content size (it is not laid out yet).
    s.pending = s.body > 0;
  }, [split]);
  return useMemo(
    () => ({
      ref,
      onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
        const s = state.current;
        if (s.pending) return;
        s.body = bodyScrollOf(s.split, e.nativeEvent.contentOffset.y, s.tabTop);
      },
      onTabsLayout: (e: LayoutChangeEvent) => {
        state.current.tabTop = e.nativeEvent.layout.y;
      },
      onContentSizeChange: () => apply(),
    }),
    [apply],
  );
}
