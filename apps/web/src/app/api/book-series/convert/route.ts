import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdmin } from '@/server/auth/require-admin';
import { recordAuditEvent } from '@/server/audit/record';
import { auditContext } from '@/server/audit/request';
import { BookSeriesTargetNotFound, convertToBookSeries } from '@/server/db/book-series-convert';
import { ConvertToBookSeriesBody } from '@/server/openapi/schemas/book-series';

export const dynamic = 'force-dynamic';

/**
 * POST /api/book-series/convert - admin-only. Atomically converts the selected
 * standalone titles into a collection: create-or-merge (by the candidate's
 * externalId), link every title with linkSource 'manual', apply provider
 * metadata + catalogue entries, and move titles out of any other collection
 * (reported in `moved`). With `manualName` instead of a candidate, creates a
 * blank manual collection. With `targetBookSeriesId` instead, merges the
 * titles into that existing collection (any source) without touching its
 * metadata: 404 `book-series-not-found` for an unknown id, 422 on a content
 * type mismatch. Exactly one of candidate / manualName / targetBookSeriesId.
 * Idempotent: re-converting into the same collection
 * is a no-op merge.
 */
export async function POST(req: Request): Promise<NextResponse> {
  const ctx = await requireAdmin(req);
  if ('status' in ctx) {
    return NextResponse.json(
      { message: ctx.message, ...(ctx.status === 403 ? { code: 'forbidden' } : {}) },
      { status: ctx.status },
    );
  }

  let body: z.infer<typeof ConvertToBookSeriesBody>;
  try {
    body = ConvertToBookSeriesBody.parse(await req.json());
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof z.ZodError ? e.message : 'Invalid JSON body' },
      { status: 400 },
    );
  }

  let result;
  try {
    result = await convertToBookSeries({
      seriesIds: body.seriesIds,
      candidate: body.candidate ?? null,
      manualName: body.manualName ?? null,
      targetBookSeriesId: body.targetBookSeriesId ?? null,
    });
  } catch (e) {
    if (e instanceof BookSeriesTargetNotFound) {
      return NextResponse.json(
        { error: e.message, code: 'book-series-not-found' },
        { status: 404 },
      );
    }
    if (e instanceof Error && /content type mismatch|does not exist/.test(e.message)) {
      return NextResponse.json({ error: e.message }, { status: 422 });
    }
    throw e;
  }

  await recordAuditEvent({
    actor: { kind: 'user', userId: ctx.user.id, username: ctx.user.username },
    action: 'book_series.convert',
    target: { kind: 'book_series', id: String(result.bookSeriesId) },
    metadata: {
      seriesIds: body.seriesIds,
      source: body.candidate?.source ?? (body.targetBookSeriesId ? 'existing' : 'manual'),
      externalId: body.candidate?.externalId ?? null,
      merged: result.merged,
      movedCount: result.moved.length,
    },
    context: auditContext(req),
  });

  return NextResponse.json(result);
}
