'use client';

import { useEffect, useState } from 'react';

/** Duration of the chrome fade and slide (matches the classes in ReaderShell). */
export const CHROME_ANIM_MS = 280;

function reducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * Keeps hideable chrome mounted long enough to animate out, and mounts it one
 * frame before animating in. `mounted` says whether to render it at all, and
 * `shown` is the target visual state (drive opacity, transform and
 * pointer-events from it). With reduced motion the swap is immediate.
 */
export function useChromePresence(show: boolean): {
  mounted: boolean;
  shown: boolean;
  settled: boolean;
} {
  const [mounted, setMounted] = useState(show);
  const [shown, setShown] = useState(show);
  const [settled, setSettled] = useState(show);

  useEffect(() => {
    if (show) {
      setMounted(true);
      if (reducedMotion()) {
        setShown(true);
        setSettled(true);
        return;
      }
      setSettled(false);
      const raf = requestAnimationFrame(() => setShown(true));
      const done = setTimeout(() => setSettled(true), CHROME_ANIM_MS + 20);
      return () => {
        cancelAnimationFrame(raf);
        clearTimeout(done);
      };
    }
    setShown(false);
    setSettled(false);
    if (reducedMotion()) {
      setMounted(false);
      return;
    }
    const t = setTimeout(() => setMounted(false), CHROME_ANIM_MS);
    return () => clearTimeout(t);
  }, [show]);

  return { mounted, shown, settled };
}
