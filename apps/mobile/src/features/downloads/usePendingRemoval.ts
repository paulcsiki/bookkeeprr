// Deferred removal with Undo. Deleting files cannot be undone, so a removal
// hides the rows at once, shows a toast with Undo, and only deletes the files
// once the toast has had its time. Undo cancels the pending deletion.
//
// Pending batches live at module level, not in the screen: the toast is global
// and stays up after the screen unmounts, so its Undo must still work from
// anywhere, and the deletion still commits when the window ends.

import { useCallback } from 'react';
import { create } from 'zustand';
import { toast } from '@/state/toastStore';
import type { DownloadUnit } from './model';

/**
 * How long Undo is offered before the files are deleted. The Maestro harness
 * (EXPO_PUBLIC_MOBILE_E2E) gets a longer window: on iOS a tap command returns
 * only after the screen settles (about 5 s on a loaded simulator), which is
 * longer than the real window, so a flow could never see the Undo toast.
 */
export const UNDO_MS = process.env.EXPO_PUBLIC_MOBILE_E2E === '1' ? 10_000 : 4000;

type Commit = (units: DownloadUnit[]) => Promise<void>;

/** Keys of units hidden while their removal waits out the Undo window (or runs). */
const usePendingKeys = create<{ keys: ReadonlySet<string> }>(() => ({ keys: new Set() }));

const batches = new Map<
  number,
  { units: DownloadUnit[]; timer: ReturnType<typeof setTimeout>; commit: Commit }
>();
let seq = 0;

function release(keys: ReadonlySet<string>): void {
  usePendingKeys.setState((s) => ({ keys: new Set([...s.keys].filter((k) => !keys.has(k))) }));
}

function settle(id: number, run: boolean): void {
  const b = batches.get(id);
  if (!b) return;
  clearTimeout(b.timer);
  batches.delete(id);
  const keys = new Set(b.units.map((u) => u.key));
  if (run) void b.commit(b.units).finally(() => release(keys));
  else release(keys);
}

/** Hide `units`, offer Undo for UNDO_MS, then run `commit`. */
export function scheduleRemoval(units: DownloadUnit[], message: string, commit: Commit): void {
  if (units.length === 0) return;
  const id = ++seq;
  const timer = setTimeout(() => settle(id, true), UNDO_MS);
  batches.set(id, { units, timer, commit });
  usePendingKeys.setState((s) => ({ keys: new Set([...s.keys, ...units.map((u) => u.key)]) }));
  toast({
    message,
    durationMs: UNDO_MS,
    action: { label: 'Undo', onPress: () => settle(id, false) },
  });
}

export function usePendingRemoval(commit: Commit) {
  const pending = usePendingKeys((s) => s.keys);
  const remove = useCallback(
    (units: DownloadUnit[], message: string) => scheduleRemoval(units, message, commit),
    [commit],
  );
  return { pending, remove };
}
