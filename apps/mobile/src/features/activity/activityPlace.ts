// The user's place in Activity, kept above the phone / tablet swap.
// `screens/Activity.tsx` renders PhoneActivity or TabletActivity by layout
// class, two different trees, so a fold or unfold remounts the screen body. What
// the user was doing (which view, which download, an open detail / dialog)
// lives here instead of in component state, and survives the swap.

import { useCallback } from 'react';
import { create } from 'zustand';
import type { Download } from '@/api/schemas';
import type { ActivityView } from './model';

export type ActivityConfirm = 'history' | 'blocked' | null;

export interface ActivityPlace {
  view: ActivityView;
  /** The download selected in the list / detail split (the tablet's right pane). */
  selId: number | null;
  /** The phone detail sheet (or the tablet portrait sheet) is open on `selId`. */
  detailOpen: boolean;
  removeRows: Download[] | null;
  deleteFiles: boolean;
  confirm: ActivityConfirm;
}

const INITIAL: ActivityPlace = {
  view: 'queue',
  selId: null,
  detailOpen: false,
  removeRows: null,
  deleteFiles: true,
  confirm: null,
};

export const useActivityPlaceStore = create<ActivityPlace>(() => ({ ...INITIAL }));

/** Back to the start (the screen was left). */
export const resetActivityPlace = () => useActivityPlaceStore.setState({ ...INITIAL });

type Setter<T> = (v: T | ((prev: T) => T)) => void;

/** `[value, setValue]` for one field, with the same call shape as `useState`. */
export function useActivityPlaceField<K extends keyof ActivityPlace>(
  key: K,
): [ActivityPlace[K], Setter<ActivityPlace[K]>] {
  const value = useActivityPlaceStore((s) => s[key]);
  const set = useCallback<Setter<ActivityPlace[K]>>(
    (v) =>
      useActivityPlaceStore.setState((s) => {
        const next =
          typeof v === 'function' ? (v as (p: ActivityPlace[K]) => ActivityPlace[K])(s[key]) : v;
        return { [key]: next } as unknown as Partial<ActivityPlace>;
      }),
    [key],
  );
  return [value, set];
}
