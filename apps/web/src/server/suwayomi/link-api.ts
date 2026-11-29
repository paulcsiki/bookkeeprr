/**
 * Shared logic for the Suwayomi link routes (pending-links confirm and the
 * series-page manual link), so both apply the same granularity rule.
 */
import { NextResponse } from 'next/server';
import {
  confirmLinkChecked,
  type ConfirmLinkInput,
  type ConfirmLinkResult,
} from '@/server/db/suwayomi-links';
import type { z } from 'zod';
import type { SuwayomiManualLinkBody } from '@/server/openapi/schemas/suwayomi';
import { ensureSuwayomiIndexer } from '@/server/db/indexers';
import { enqueueJob } from '@/server/db/jobs';
import { isSuwayomiConfigured, suwayomiSetting } from '@/server/db/settings/suwayomi';
import { recordAuditEvent } from '@/server/audit/record';
import { auditContext } from '@/server/audit/request';
import type { AdminContext } from '@/server/auth/require-admin';
import type { SeriesRow } from '@/server/db/schema';

export function seriesTitle(s: SeriesRow): string {
  return s.titleEnglish ?? s.titleRomaji ?? s.titleNative ?? `Series #${s.id}`;
}

/** Positive integer path id, or null. */
export function parseId(raw: string): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

type SuwayomiManualLinkBodyType = z.infer<typeof SuwayomiManualLinkBody>;

/** 400 message when `ownedThroughChapter` is sent without `switchToChapters: true`. */
/** A confirm outcome; a successful one also carries the queued poll job. */
export type ConfirmOutcome =
  ConfirmLinkResult | (Extract<ConfirmLinkResult, { kind: 'ok' }> & { pollJobId: number | null });

export const OWNED_THROUGH_NEEDS_SWITCH =
  'ownedThroughChapter is only accepted together with switchToChapters: true';

/**
 * Map a parsed manual-link body to the confirm input, or return the 400
 * detail when `ownedThroughChapter` is sent without `switchToChapters: true`.
 * Shared by the series-page PUT and link-on-create.
 */
export function manualLinkInput(
  body: SuwayomiManualLinkBodyType,
): { input: ConfirmLinkInput } | { error: string } {
  const { switchToChapters, ownedThroughChapter, ...p } = body;
  if (ownedThroughChapter !== undefined && switchToChapters !== true) {
    return { error: OWNED_THROUGH_NEEDS_SWITCH };
  }
  return {
    input: {
      switchToChapters,
      ownedThroughChapter,
      picked: {
        sourceId: p.sourceId,
        sourceName: p.sourceName,
        mangaId: p.mangaId,
        mangaTitle: p.mangaTitle,
        mangaUrl: p.mangaUrl,
        thumbnailUrl: p.thumbnailUrl ?? null,
        chapterCount: p.chapterCount ?? null,
      },
    },
  };
}

/**
 * Confirm a series' link (the existing proposal, or `picked` for a manual
 * pick) atomically with the optional switch to chapters (see
 * `confirmLinkChecked`). On success, queues a poll of the Suwayomi indexer so
 * the new link's chapters show up promptly.
 */
export async function confirmSeriesLink(
  seriesId: number,
  input: ConfirmLinkInput,
): Promise<ConfirmOutcome> {
  const outcome = await confirmLinkChecked(seriesId, input);
  if (outcome.kind === 'ok') return { ...outcome, pollJobId: await enqueueSuwayomiPoll() };
  return outcome;
}

/** Queue a poll of the Suwayomi indexer row (only while Suwayomi is configured). */
export async function enqueueSuwayomiPoll(): Promise<number | null> {
  if (!isSuwayomiConfigured(await suwayomiSetting.get())) return null;
  const indexerId = await ensureSuwayomiIndexer();
  return enqueueJob('indexer_poll', { indexerId });
}

/** Map a confirm outcome to its HTTP response. */
export function confirmResponse(outcome: ConfirmOutcome): NextResponse {
  switch (outcome.kind) {
    case 'series-not-found':
      return NextResponse.json({ error: 'series not found' }, { status: 404 });
    case 'no-link':
      return NextResponse.json({ error: 'no Suwayomi link for this series' }, { status: 404 });
    case 'not-confirmable':
      return NextResponse.json(
        {
          error: 'link-not-confirmable',
          detail: `the link is ${outcome.status}; pick a manga to re-link instead`,
        },
        { status: 409 },
      );
    case 'proposal-changed':
      return NextResponse.json({ error: 'proposal-changed' }, { status: 409 });
    case 'needs-granularity-choice':
      return NextResponse.json(
        { error: 'needs-granularity-choice', ownedVolumeFiles: outcome.ownedVolumeFiles },
        { status: 409 },
      );
    case 'ok':
      return NextResponse.json({
        link: outcome.link,
        needsGranularityChoice: outcome.needsGranularityChoice,
        // Only confirm and the manual link queue a poll; clients wait on it to
        // refresh releases. Absent for other callers.
        ...('pollJobId' in outcome ? { pollJobId: outcome.pollJobId } : {}),
      });
  }
}

/**
 * Audit a successful confirm: the link change itself, plus a `series.update`
 * event when the series was switched to chapter granularity.
 */
export async function auditConfirm(
  req: Request,
  ctx: AdminContext,
  action: string,
  seriesId: number,
  outcome: Extract<ConfirmLinkResult, { kind: 'ok' }>,
  input: ConfirmLinkInput,
): Promise<void> {
  await auditLinkChange(req, ctx, action, seriesId, {
    mangaId: outcome.link.mangaId,
    sourceId: outcome.link.sourceId,
    switchToChapters: input.switchToChapters ?? null,
  });
  if (outcome.switched) {
    await recordAuditEvent({
      actor: { kind: 'user', userId: ctx.user.id, username: ctx.user.username },
      action: 'series.update',
      target: { kind: 'series', id: String(seriesId) },
      metadata: {
        fields: ['granularity', 'ownedThroughChapter'],
        granularity: 'chapter',
        ownedThroughChapter: input.ownedThroughChapter ?? null,
        reason: 'suwayomi-link-confirm',
      },
      context: auditContext(req),
    });
  }
}

/** Audit a link change made by an admin. */
export async function auditLinkChange(
  req: Request,
  ctx: AdminContext,
  action: string,
  seriesId: number,
  metadata: Record<string, unknown> = {},
): Promise<void> {
  await recordAuditEvent({
    actor: { kind: 'user', userId: ctx.user.id, username: ctx.user.username },
    action,
    target: { kind: 'series', id: String(seriesId) },
    metadata,
    context: auditContext(req),
  });
}

/** Parse an optional JSON body: an empty body is `{}`, malformed JSON is null. */
export async function readOptionalJson(req: Request): Promise<unknown> {
  const text = await req.text();
  if (text.trim() === '') return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}
