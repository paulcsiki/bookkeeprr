import { z } from 'zod';

// ─────────────────────────────────────────────────────────────────────────────
// Releases family — POST /api/releases/{id}/grab takes no body; this module
// holds the shared grab response (also returned by the interactive force-grab
// route, which keeps the status mapping in one place via _grab-helpers).
// ─────────────────────────────────────────────────────────────────────────────

/** 201 body of POST /api/releases/{id}/grab and POST /api/search/interactive/grab. */
export const ReleaseGrabResponse = z.object({
  downloadId: z.number().int(),
  qbtHash: z.string(),
  status: z.literal('queued'),
});

/** 409 body of the grab routes: the error plus a machine-readable reason. */
export const GrabConflictResponse = z.object({
  error: z.string(),
  code: z.enum(['already-grabbed', 'duplicate-grab', 'suwayomi-not-linked']),
  /** The download row that blocks the grab (absent for `suwayomi-not-linked`). */
  downloadId: z.number().int().optional(),
});

/** Optional body of POST /api/releases/{id}/grab. */
export const ReleaseGrabBody = z.object({
  /** "Grab anyway": revive the release's own failed/superseded download and lift its rejection. */
  force: z.boolean().optional(),
});
