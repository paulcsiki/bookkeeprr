// 429 from the anonymous sign-in routes (password, two-factor, pairing code
// exchange, token refresh): the server's per-address failure budget. Always a
// form error with the wait, never a sign-out.

/** Seconds to wait from a Retry-After header (seconds form), or null. */
export function retryAfterSeconds(header: string | null | undefined): number | null {
  if (header === null || header === undefined) return null;
  const n = Number(header.trim());
  return Number.isFinite(n) && n > 0 ? Math.ceil(n) : null;
}

/** "30 seconds", "1 minute", "15 minutes" (same wording as the server). */
export function formatWait(seconds: number): string {
  if (seconds < 60) return `${seconds} ${seconds === 1 ? 'second' : 'seconds'}`;
  const minutes = Math.ceil(seconds / 60);
  return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
}

/** "Too many attempts. Try again in 30 seconds." */
export function tooManyAttemptsMessage(waitSeconds: number | null): string {
  return waitSeconds === null
    ? 'Too many attempts. Try again in a few minutes.'
    : `Too many attempts. Try again in ${formatWait(waitSeconds)}.`;
}
