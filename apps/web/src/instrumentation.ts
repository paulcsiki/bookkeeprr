/**
 * Next.js instrumentation hook: runs once when the server starts.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { peerStampWarning, signingSecretWarning } = await import('@/server/startup-checks');
  const warnings: Array<[string, string | null]> = [
    ['no_peer_stamp', peerStampWarning(process.env)],
    ['short_session_secret', signingSecretWarning(process.env)],
  ];
  if (warnings.every(([, w]) => w === null)) return;
  const { logger } = await import('@/server/logger');
  const log = logger().child({ component: 'startup' });
  for (const [event, warning] of warnings) {
    if (warning !== null) log.warn({ event }, warning);
  }
}
