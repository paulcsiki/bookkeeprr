/**
 * Timing helpers for the mobile pairing code, shared by the web dialog and the
 * mobile "Sign in another device" screen. Pure and RN-safe.
 */

/** How long a pairing code lives before the server rejects it. */
export const PAIR_CODE_TTL_MS = 300_000;

/** Regenerate the pairing code once this little time is left on it. */
export const REFRESH_THRESHOLD_MS = 60_000;

/** True when the displayed code is inside its refresh window or already dead. */
export function shouldRefresh(expiresAtMs: number, nowMs: number): boolean {
  return expiresAtMs - nowMs <= REFRESH_THRESHOLD_MS;
}

/** `M:SS`, clamped at `0:00`. */
export function formatCountdown(msRemaining: number): string {
  const total = Math.max(0, Math.floor(msRemaining / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

/** `4 min 59 sec`, or `59 sec` under a minute; clamped at `0 sec`. */
export function formatCountdownLong(msRemaining: number): string {
  const total = Math.max(0, Math.floor(msRemaining / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return minutes > 0 ? `${minutes} min ${seconds} sec` : `${seconds} sec`;
}
