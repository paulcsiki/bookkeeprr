// How a download result that the user cannot act on is reported. A
// user-started download that fails for a reason retrying won't fix (an older
// server without the EPUB entries route, an unsafe book layout, a file the
// user may not read, not enough storage, a damaged download) is wiped or
// parked by the store, so the button that started it must say why, or the
// book silently never shows up under Downloads.

import { toast } from '@/state/toastStore';
import type { DownloadActionResult } from '@/state/readerDownloadsStore';

export const OFFLINE_FAIL_MESSAGE = "Couldn't save this book offline";

/** The reason sentence for each result reason the user should hear about. */
const REASON_SUB: Record<string, string> = {
  'epub-server-outdated': 'Update the server to save EPUB books offline.',
  'epub-file-missing': "This book's file is no longer on the server.",
  unauthorized: 'Sign in again to save this book.',
  'unsafe-epub': 'The book has an unsafe file layout.',
  'size-mismatch': 'The download was damaged. Try again.',
  'insufficient-storage': 'There is not enough storage on this device.',
  forbidden: "You don't have access to this file.",
  'unsupported-readable': "This file can't be read offline.",
  // No account known yet (a fresh sign-in before /me answers): N8-3.
  'not-signed-in': 'Still checking your account. Try again in a moment.',
};

/** The reason sentence for a failed download, or null when it isn't reported. */
export function offlineFailSub(reason: string): string | null {
  return REASON_SUB[reason] ?? null;
}

/**
 * The line a stopped download shows on its Downloads row, from the reason its
 * last attempt failed, or null when there is nothing to say (a user pause).
 */
export function downloadFailCopy(reason: string | undefined): string | null {
  if (!reason || reason === 'wifi-required') return null;
  const sub =
    offlineFailSub(reason) ??
    (reason === 'download-failed'
      ? 'The connection to the server dropped. It picks up where it stopped.'
      : null);
  return sub ? `${OFFLINE_FAIL_MESSAGE}: ${sub}` : null;
}

/** The note for a book saved with some pages left to the server. */
export function skippedPagesCopy(n: number): string | null {
  if (n <= 0) return null;
  return n === 1
    ? "1 page couldn't be prepared offline and loads from the server when you're online."
    : `${n} pages couldn't be prepared offline and load from the server when you're online.`;
}

/** How long refusals that arrive together are gathered into one toast. */
export const OFFLINE_FAIL_COALESCE_MS = 400;

/**
 * Wait for user-started downloads and report them (never throws). Failures
 * with a reason the user can act on are reported as they arrive, gathered
 * into one toast that says how many were not saved when a `noun` is given.
 */
export function settleDownloads(
  pending: readonly Promise<DownloadActionResult>[],
  noun?: { one: string; many: string },
): Promise<void> {
  let failed = 0;
  let firstSub: string | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const flush = () => {
    timer = null;
    const message =
      failed > 1 && noun ? `Couldn't save ${failed} ${noun.many} offline` : OFFLINE_FAIL_MESSAGE;
    const rest = pending.length > failed;
    const sub =
      rest && pending.length > 1 ? `${firstSub ?? ''} The rest are downloading.` : firstSub;
    toast({ message, ...(sub ? { sub: sub.trim() } : {}), tone: 'err' });
    failed = 0;
    firstSub = null;
  };
  const settled = pending.map((p) =>
    Promise.resolve(p)
      .then(
        (r): DownloadActionResult => r ?? { ok: false, reason: 'error' },
        (): DownloadActionResult => ({ ok: false, reason: 'error' }),
      )
      .then((r) => {
        if (r.ok && r.skipped) {
          const note = skippedPagesCopy(r.skipped);
          if (note) toast({ message: 'Saved for offline reading', sub: note });
        }
        const sub = r.ok ? null : offlineFailSub(r.reason);
        if (sub !== null) {
          failed += 1;
          firstSub ??= sub;
          timer ??= setTimeout(flush, OFFLINE_FAIL_COALESCE_MS);
        }
        return r;
      }),
  );
  return Promise.all(settled)
    .then(() => undefined)
    .catch(() => undefined);
}
