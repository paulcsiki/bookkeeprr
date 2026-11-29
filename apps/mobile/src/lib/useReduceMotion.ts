import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/**
 * The OS "reduce motion" setting (iOS Reduce Motion, Android remove
 * animations), live. Starts false until the first read resolves.
 */
export function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let alive = true;
    // Promise.resolve: tolerate test doubles that return nothing.
    Promise.resolve(AccessibilityInfo.isReduceMotionEnabled())
      .then((v) => {
        if (alive) setReduce(v === true);
      })
      .catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (v: boolean) =>
      setReduce(v),
    );
    return () => {
      alive = false;
      sub?.remove();
    };
  }, []);
  return reduce;
}
