'use client';

import { useEffect, useRef, useState } from 'react';

/** How long a freshly imported unit shows its "Imported" badge. */
export const IMPORTED_FLASH_MS = 1500;

const IN_FLIGHT: ReadonlySet<string> = new Set(['searching', 'queued', 'downloading', 'importing']);

/**
 * Ids of units that just went from an in-flight state to owned; each stays in
 * the set for IMPORTED_FLASH_MS. Shared by the Volumes and Chapters tabs.
 */
export function useJustImported(
  units: readonly { id: number; state: string }[],
): ReadonlySet<number> {
  const prev = useRef<Map<number, string>>(new Map());
  const timers = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());
  const [flashing, setFlashing] = useState<ReadonlySet<number>>(new Set());

  useEffect(() => {
    const fresh: number[] = [];
    for (const t of units) {
      const before = prev.current.get(t.id);
      if (t.state === 'owned' && before && IN_FLIGHT.has(before)) fresh.push(t.id);
    }
    prev.current = new Map(units.map((t) => [t.id, t.state]));
    if (fresh.length === 0) return;
    setFlashing((s) => new Set([...s, ...fresh]));
    for (const id of fresh) {
      clearTimeout(timers.current.get(id));
      timers.current.set(
        id,
        setTimeout(() => {
          timers.current.delete(id);
          setFlashing((s) => {
            const next = new Set(s);
            next.delete(id);
            return next;
          });
        }, IMPORTED_FLASH_MS),
      );
    }
  }, [units]);

  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const h of pending.values()) clearTimeout(h);
    };
  }, []);

  return flashing;
}
