import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing } from 'react-native';
import { useReduceMotion } from '@/lib/useReduceMotion';
import { useLayout, type LayoutInfo } from './useLayout';

/** The designs' resize spring: 460 ms, `cubic-bezier(.32, .72, 0, 1)`. */
export const FOLD_MORPH_MS = 460;
export const FOLD_EASING = Easing.bezier(0.32, 0.72, 0, 1);
/** Where the settle starts (the designs dim to 55% and scale to 98.5% while re-laying out). */
export const FOLD_DIM_OPACITY = 0.55;
export const FOLD_DIM_SCALE = 0.985;

/**
 * What counts as a fold or unfold: the layout class changing, or the unfolded
 * two-pane breakpoint (700) being crossed. A tablet rotating through its own
 * 900 breakpoint is not a fold and does not animate.
 */
export function foldTransitionKey(layout: Pick<LayoutInfo, 'class' | 'twoPane'>): string {
  return layout.class === 'tablet' ? 'tablet' : `${layout.class}:${layout.twoPane}`;
}

const MorphCtx = createContext(false);

/** True while the fold settle animation runs (hold expensive measuring until it ends). */
export function useFoldMorphing(): boolean {
  return useContext(MorphCtx);
}

/**
 * Wraps the app once (the shell does). The OS resizes the window on a fold and
 * the content re-lays out at once; this reproduces the designs' continuity: the
 * content starts dimmed and slightly scaled and eases to full over
 * `FOLD_MORPH_MS`. Children are never remounted (same element path in every
 * state), nothing animates on mount, and reduced motion skips the animation.
 * The designs' 3px blur has no RN equivalent and is dropped.
 */
export function FoldTransition({
  children,
  testID = 'fold-transition',
}: {
  children: ReactNode;
  testID?: string | undefined;
}) {
  const layout = useLayout();
  const key = foldTransitionKey(layout);
  const reduce = useReduceMotion();
  const progress = useRef(new Animated.Value(1)).current;
  const lastKey = useRef(key);
  const [morphing, setMorphing] = useState(false);

  useEffect(() => {
    if (lastKey.current === key) return undefined;
    lastKey.current = key;
    if (reduce) return undefined;
    setMorphing(true);
    progress.setValue(0);
    const run = Animated.timing(progress, {
      toValue: 1,
      duration: FOLD_MORPH_MS,
      easing: FOLD_EASING,
      useNativeDriver: true,
    });
    run.start(({ finished }) => {
      if (finished) setMorphing(false);
    });
    return () => run.stop();
  }, [key, reduce, progress]);

  return (
    <MorphCtx.Provider value={morphing}>
      <Animated.View
        testID={testID}
        style={{
          flex: 1,
          opacity: progress.interpolate({
            inputRange: [0, 1],
            outputRange: [FOLD_DIM_OPACITY, 1],
          }),
          transform: [
            {
              scale: progress.interpolate({
                inputRange: [0, 1],
                outputRange: [FOLD_DIM_SCALE, 1],
              }),
            },
          ],
        }}
      >
        {children}
      </Animated.View>
    </MorphCtx.Provider>
  );
}
