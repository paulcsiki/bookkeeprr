import { useEffect, useRef, useState } from 'react';
import { useSheetHandoff } from './Sheet';

type Which = 'first' | 'second' | null;

/**
 * Two sheets that replace each other (a form and the question it can raise):
 * at most one is open, and switching from one to the other waits until the
 * closing one has gone. iOS silently drops a modal presented while another is
 * on screen or still sliding out (`useSheetHandoff`); Android switches at once.
 * `second` wins when both are wanted. Opening from nothing and closing are
 * immediate.
 */
export function useOneSheetAtATime(
  wantFirst: boolean,
  wantSecond: boolean,
): { firstOpen: boolean; secondOpen: boolean } {
  const handoff = useSheetHandoff();
  const desired: Which = wantSecond ? 'second' : wantFirst ? 'first' : null;
  const [shown, setShown] = useState<Which>(desired);
  const desiredRef = useRef<Which>(desired);
  const shownRef = useRef<Which>(shown);
  useEffect(() => {
    desiredRef.current = desired;
    shownRef.current = shown;
  });
  useEffect(() => {
    const current = shownRef.current;
    if (desired === current) return;
    if (current === null || desired === null) {
      setShown(desired);
      return;
    }
    // Swap: close the one on screen, present the other once it has gone (the
    // latest wish wins if it changed meanwhile).
    setShown(null);
    handoff(() => setShown(desiredRef.current));
  }, [desired, handoff]);
  return { firstOpen: shown === 'first', secondOpen: shown === 'second' };
}
