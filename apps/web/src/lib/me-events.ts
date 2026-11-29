/**
 * A tiny same-tab signal that the signed-in user's profile changed (name,
 * email or photo), so the top-bar account menu can refetch instead of the
 * page doing a full reload.
 */
const EVENT = 'bookkeeprr:me-changed';

export function notifyMeChanged(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(EVENT));
}

export function onMeChanged(fn: () => void): () => void {
  window.addEventListener(EVENT, fn);
  return () => window.removeEventListener(EVENT, fn);
}
