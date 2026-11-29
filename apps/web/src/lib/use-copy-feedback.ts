'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/** How long a copy button shows its "Copied" state. */
export const COPIED_MS = 1400;

/**
 * Clipboard copy with short-lived feedback. `copied` holds the key of the
 * last copied item until it times out; `failed` holds the key of an item
 * whose copy failed (until the next attempt), so one hook can drive many
 * buttons. `reset` clears both (e.g. when the surface holding them closes).
 */
export function useCopyFeedback(): {
  copied: string | null;
  failed: string | null;
  copy: (key: string, text: string) => void;
  reset: () => void;
} {
  const [copied, setCopied] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The clipboard write can settle after unmount; arming a timer then would
  // outlive the component (and, in tests, the jsdom window).
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = null;
    };
  }, []);

  const copy = useCallback((key: string, text: string) => {
    setFailed(null);
    // navigator.clipboard is missing outside secure contexts (plain-http LAN
    // installs), and some browsers throw synchronously instead of rejecting;
    // only claim "Copied" once the write actually succeeded.
    let write: Promise<void> | undefined;
    try {
      write = navigator.clipboard?.writeText(text);
    } catch {
      write = undefined;
    }
    if (!write) {
      setCopied(null);
      setFailed(key);
      return;
    }
    write.then(
      () => {
        if (!mounted.current) return;
        setCopied(key);
        if (timer.current !== null) clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(null), COPIED_MS);
      },
      () => {
        if (!mounted.current) return;
        setCopied(null);
        setFailed(key);
      },
    );
  }, []);

  const reset = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    setCopied(null);
    setFailed(null);
  }, []);

  return { copied, failed, copy, reset };
}
