import { DeviceEventEmitter, NativeModules } from 'react-native';
import { useFoldStore } from './foldStore';

/**
 * Optional native module (Android: FoldStateModule.kt on androidx.window; iOS 27.1+:
 * FoldStateModule.swift on UIHingeInteraction). Same contract on both; see the
 * foldable foundation spec, "Native contract".
 */
interface NativeFoldModule {
  getCurrent?: () => Promise<unknown>;
  /** RN event-emitter protocol: iOS only delivers events once something has subscribed. */
  addListener?: (eventName: string) => void;
  removeListeners?: (count: number) => void;
}

export const FOLD_EVENT = 'bookkeeprrFoldChanged';

let refs = 0;
/** Bumped on every release to zero, so a getCurrent() started earlier is ignored when it resolves late. */
let generation = 0;
let sub: { remove: () => void } | null = null;

/**
 * Starts listening to the native fold module while at least one consumer is
 * mounted. Returns the detach function. Without the module (iPhones and iPads,
 * builds that do not ship it, tests) this is a no-op, so posture stays `flat` and
 * layouts rely on the window size alone.
 */
export function attachFoldSource(): () => void {
  const mod = (NativeModules as { BookkeeprrFoldState?: NativeFoldModule }).BookkeeprrFoldState;
  if (!mod) return () => undefined;
  refs += 1;
  if (refs === 1) {
    sub = DeviceEventEmitter.addListener(FOLD_EVENT, (payload: unknown) =>
      useFoldStore.getState().setRaw(payload),
    );
    mod.addListener?.(FOLD_EVENT);
    const mine = generation;
    mod
      .getCurrent?.()
      .then((payload) => {
        if (mine === generation && refs > 0) useFoldStore.getState().setRaw(payload);
      })
      .catch(() => undefined);
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    refs -= 1;
    if (refs === 0) {
      generation += 1;
      sub?.remove();
      sub = null;
      mod.removeListeners?.(1);
      useFoldStore.getState().setRaw(null);
    }
  };
}
