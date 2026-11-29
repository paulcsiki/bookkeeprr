/**
 * Link a freshly created series to a Suwayomi manga picked at create time
 * (`suwayomiLink` on POST /api/series). Same mapping and audit as the
 * series-page manual link; the series exists either way, so a refused link is
 * reported in the result rather than failing the create.
 */
import type { z } from 'zod';
import type { AdminContext } from '@/server/auth/require-admin';
import type { SuwayomiManualLinkBody } from '@/server/openapi/schemas/suwayomi';
import { logger } from '@/server/logger';
import { confirmLinkChecked } from '@/server/db/suwayomi-links';
import { getSeries, updateSeries } from '@/server/db/series';
import { auditConfirm, enqueueSuwayomiPoll, manualLinkInput } from './link-api';

export type CreateLinkResult =
  | { ok: true; pollJobId: number | null; needsGranularityChoice: boolean }
  | { ok: false; error: string; ownedVolumeFiles?: number };

/** Same-origin cover for a series whose cover comes from its Suwayomi link. */
export function suwayomiCoverPath(seriesId: number): string {
  return `/api/series/${seriesId}/suwayomi-cover`;
}

/**
 * A series created from the source's own details has no cover, or the
 * admin-only thumbnail proxy URL the client sent. Point it at the series'
 * Suwayomi cover route, which any signed-in user can load. A real metadata
 * cover is kept.
 */
export async function adoptSuwayomiCover(seriesId: number): Promise<void> {
  const row = await getSeries(seriesId);
  if (!row) return;
  const cover = row.coverUrl;
  if (cover && !cover.startsWith('/api/suwayomi/thumbnail')) return;
  await updateSeries(seriesId, { coverUrl: suwayomiCoverPath(seriesId) });
}

export async function linkOnCreate(
  req: Request,
  admin: AdminContext,
  seriesId: number,
  link: z.infer<typeof SuwayomiManualLinkBody>,
): Promise<CreateLinkResult> {
  const log = logger().child({ component: 'suwayomi-create-link', seriesId });
  const mapped = manualLinkInput(link);
  if ('error' in mapped) return { ok: false, error: 'invalid-link' };

  // The series row already exists, so nothing here may throw: a failure is
  // reported in the result and the create still answers 201.
  let outcome: Awaited<ReturnType<typeof confirmLinkChecked>>;
  try {
    outcome = await confirmLinkChecked(seriesId, mapped.input);
  } catch (err) {
    log.error({ err: (err as Error).message }, 'link on create failed');
    return { ok: false, error: 'link-failed' };
  }
  switch (outcome.kind) {
    case 'ok': {
      // The link is confirmed from here on: later steps are best-effort.
      let pollJobId: number | null = null;
      try {
        pollJobId = await enqueueSuwayomiPoll();
      } catch (err) {
        log.error({ err: (err as Error).message }, 'poll enqueue after link on create failed');
      }
      try {
        await adoptSuwayomiCover(seriesId);
      } catch (err) {
        log.error({ err: (err as Error).message }, 'cover update after link on create failed');
      }
      try {
        await auditConfirm(req, admin, 'suwayomi.link_set', seriesId, outcome, mapped.input);
      } catch (err) {
        log.error({ err: (err as Error).message }, 'audit after link on create failed');
      }
      return { ok: true, pollJobId, needsGranularityChoice: outcome.needsGranularityChoice };
    }
    case 'needs-granularity-choice':
      return {
        ok: false,
        error: 'needs-granularity-choice',
        ownedVolumeFiles: outcome.ownedVolumeFiles,
      };
    default:
      return { ok: false, error: outcome.kind };
  }
}
