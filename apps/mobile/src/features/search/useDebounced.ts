import { useEffect, useState } from 'react';

/** Debounced value of a search term; an empty (or blank) term applies at once. */
export function useDebounced(value: string, ms: number): string {
  const [v, setV] = useState(value);
  useEffect(() => {
    const h = setTimeout(() => setV(value), ms);
    return () => clearTimeout(h);
  }, [value, ms]);
  return value.trim() ? v : '';
}

export const SEARCH_DEBOUNCE_MS = 250;
