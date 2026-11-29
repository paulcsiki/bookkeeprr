'use client';

import { useEffect, useState } from 'react';
import { localToday } from './lib';

/**
 * The viewer's local calendar date, or null until mounted. The server renders
 * without it (it only knows UTC), so nothing claims to be "today" until the
 * browser can say which day that is; it rolls over at local midnight.
 */
export function useViewerToday(): Date | null {
  const [today, setToday] = useState<Date | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = (): void => {
      const now = new Date();
      setToday(localToday(now));
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = setTimeout(tick, midnight.getTime() - now.getTime() + 1000);
    };
    tick();
    return () => clearTimeout(timer);
  }, []);
  return today;
}
