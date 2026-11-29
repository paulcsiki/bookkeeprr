'use client';

import { useEffect, useState, type RefObject } from 'react';

/**
 * True while the element is on screen (used to start and pause loops).
 * Returns true on the server and where IntersectionObserver is missing, so
 * content is never hidden by a failed observer. With `once`, stays true after
 * the first time the element is seen.
 */
export function useInView(
  ref: RefObject<Element | null>,
  opts: { once?: boolean; margin?: string; threshold?: number } = {},
): boolean {
  const { once = false, margin, threshold = 0.15 } = opts;
  const [inView, setInView] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    // Already on screen at mount (above the fold): stay true, so server-rendered
    // content never hides and re-animates after hydration.
    const r = el.getBoundingClientRect();
    const onScreen = r.bottom > 0 && r.right > 0 && r.top < window.innerHeight && r.left < window.innerWidth;
    if (onScreen && once) return;
    if (!onScreen) setInView(false);
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e) return;
        if (e.isIntersecting) {
          setInView(true);
          if (once) io.disconnect();
        } else if (!once) setInView(false);
      },
      { rootMargin: margin ?? '0px', threshold },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [ref, once, margin, threshold]);
  return inView;
}
