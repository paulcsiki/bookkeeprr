import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdmin } from '@/server/auth/require-admin';
import { recordAuditEvent } from '@/server/audit/record';
import { auditContext } from '@/server/audit/request';
import { getBookSeries } from '@/server/db/book-series';
import { applyBookSeriesMatch, BookSeriesIdentityConflict } from '@/server/db/book-series-convert';
import { mergeBooks } from '@/server/db/book-series-view';
import { MatchBookSeriesBody } from '@/server/openapi/schemas/book-series';

export const dynamic = 'force-dynamic';

/**
 * POST /api/book-series/{id}/match - admin-only. Stamps an existing collection
 * with a confirmed provider identity (from match-candidates): overwrites
 * name/source/externalId/cover/description/totalBooks, replaces the catalogue
 * entries, and back-fills member positions without touching manually-set ones.
 * Returns the refreshed detail (same shape as GET /api/book-series/{id}).
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const ctx = await requireAdmin(req);
  if ('status' in ctx) {
    return NextResponse.json(
      { message: ctx.message, ...(ctx.status === 403 ? { code: 'forbidden' } : {}) },
      { status: ctx.status },
    );
  }

  const { id: idStr } = await params;
  const id = parseInt(idStr, 10);
  if (Number.isNaN(id)) {
    return NextResponse.json({ error: 'Invalid id' }, { status: 400 });
  }

  let body: z.infer<typeof MatchBookSeriesBody>;
  try {
    body = MatchBookSeriesBody.parse(await req.json());
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof z.ZodError ? e.message : 'Invalid JSON body' },
      { status: 400 },
    );
  }

  try {
    await applyBookSeriesMatch(id, body.candidate);
  } catch (e) {
    if (e instanceof BookSeriesIdentityConflict) {
      return NextResponse.json(
        { error: e.message, existingBookSeriesId: e.existingBookSeriesId },
        { status: 409 },
      );
    }
    if (e instanceof Error) {
      if (/does not exist/.test(e.message)) {
        return NextResponse.json({ error: 'Not found' }, { status: 404 });
      }
      if (/content type mismatch/.test(e.message)) {
        return NextResponse.json({ error: e.message }, { status: 422 });
      }
    }
    throw e;
  }

  await recordAuditEvent({
    actor: { kind: 'user', userId: ctx.user.id, username: ctx.user.username },
    action: 'book_series.match',
    target: { kind: 'book_series', id: String(id) },
    metadata: { source: body.candidate.source, externalId: body.candidate.externalId },
    context: auditContext(req),
  });

  const detail = await getBookSeries(id);
  if (!detail) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const { bookSeries, members } = detail;
  const books = mergeBooks(detail);
  return NextResponse.json({
    id: bookSeries.id,
    name: bookSeries.name,
    contentType: bookSeries.contentType,
    coverUrl: bookSeries.coverUrl ?? members[0]?.series.coverUrl ?? null,
    totalBooks: bookSeries.totalBooks,
    memberCount: members.length,
    source: bookSeries.source,
    description: bookSeries.description,
    books,
  });
}
