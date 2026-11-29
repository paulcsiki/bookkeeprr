export type FailureKind = 'stalled' | 'health_rejected' | 'missing' | 'client_failed' | 'other';

/** Classify a download's stored failure string into a coarse, UI-friendly kind. */
export function failureKind(error: string | null): FailureKind {
  if (error === null) return 'other';
  if (/^stalled-\d+m$/.test(error)) return 'stalled';
  if (/^health check rejected release:/.test(error)) return 'health_rejected';
  if (/ missing from /.test(error)) return 'missing';
  if (
    /^suwayomi /.test(error) ||
    /^malformed suwayomi ref$/.test(error) ||
    /^[a-z]+-failed$/.test(error) ||
    // A torrent client reported a failed state: `qbt-state:<state>`, `rtorrent-state:<state>`.
    /^[a-z]+-state:/.test(error)
  ) {
    return 'client_failed';
  }
  return 'other';
}
