// Add-to-library state of Discover results, shared by the Discover shelves,
// See all and the Search screen's Discover scope so a title added in one place
// shows as added (or failed) everywhere. Keyed by `resultKey` (type:sourceId).
//
// The marks are a local overlay on the server's `inLib` flag, so they must not
// outlive what they describe: a session change forgets them all (see
// state/sessionReset.ts), a fresh library list drops marks for series that are
// gone (useLibrary), and deleting a series forgets its marks.
import { create } from 'zustand';

export type AddState = 'idle' | 'adding' | 'added' | 'error';

type DiscoverAdds = {
  states: Record<string, AddState>;
  /** Last failure message per key (cleared on the next attempt). */
  errors: Record<string, string>;
  /** The series an `added` key created, when the server said. */
  seriesIds: Record<string, string>;
  /** When each key was marked `added` (ms epoch). */
  addedAt: Record<string, number>;
};

const EMPTY: DiscoverAdds = { states: {}, errors: {}, seriesIds: {}, addedAt: {} };

export const useDiscoverAdds = create<DiscoverAdds>(() => ({ ...EMPTY }));

export function setAddState(
  key: string,
  state: AddState,
  error?: string,
  seriesId?: string | null,
): void {
  useDiscoverAdds.setState((s) => {
    const errors = { ...s.errors };
    if (error !== undefined) errors[key] = error;
    else delete errors[key];
    const seriesIds = { ...s.seriesIds };
    const addedAt = { ...s.addedAt };
    if (state === 'added') {
      if (seriesId) seriesIds[key] = seriesId;
      addedAt[key] = Date.now();
    } else {
      delete seriesIds[key];
      delete addedAt[key];
    }
    return { states: { ...s.states, [key]: state }, errors, seriesIds, addedAt };
  });
}

function dropKeys(s: DiscoverAdds, keys: string[]): Partial<DiscoverAdds> {
  const states = { ...s.states };
  const seriesIds = { ...s.seriesIds };
  const addedAt = { ...s.addedAt };
  for (const k of keys) {
    delete states[k];
    delete seriesIds[k];
    delete addedAt[k];
  }
  return { states, seriesIds, addedAt };
}

/**
 * Drop `added` marks whose series is missing from a complete library list
 * fetched from `fetchStartedAt` on. A fetch that started before the add can't
 * vouch for it, so those marks stay.
 */
export function reconcileDiscoverAdds(present: ReadonlySet<string>, fetchStartedAt: number): void {
  const s = useDiscoverAdds.getState();
  const gone = Object.entries(s.seriesIds)
    .filter(([key, id]) => (s.addedAt[key] ?? Infinity) <= fetchStartedAt && !present.has(id))
    .map(([key]) => key);
  if (gone.length > 0) useDiscoverAdds.setState((cur) => dropKeys(cur, gone));
}

/** Forget every mark pointing at a series that was deleted (or found missing). */
export function forgetSeriesAdds(seriesId: number | string): void {
  const id = String(seriesId);
  const s = useDiscoverAdds.getState();
  const keys = Object.entries(s.seriesIds)
    .filter(([, v]) => v === id)
    .map(([k]) => k);
  if (keys.length > 0) useDiscoverAdds.setState((cur) => dropKeys(cur, keys));
}

/** Forget every add (session change; also a test helper). */
export function resetDiscoverAdds(): void {
  useDiscoverAdds.setState({ ...EMPTY });
}
