import { NextResponse } from 'next/server';
import { z } from 'zod';
import { inArray } from 'drizzle-orm';
import { requireAdmin } from '@/server/auth/require-admin';
import { getDb } from '@/server/db/client';
import { series } from '@/server/db/schema';
import {
  ProvidersUnavailableError,
  candidatesFromQuery,
  candidatesFromSelection,
} from '@/server/integrations/book-series/candidates';
import { MatchCandidatesBody } from '@/server/openapi/schemas/book-series';

export const dynamic = 'force-dynamic';

/**
 * POST /api/book-series/match-candidates - admin-only candidate discovery for
 * the convert-to-collection flow. Two modes: `seriesIds` runs auto-detection
 * across the selection and tallies the sagas they agree on; `query` searches
 * providers by free text. Best-effort: a partial provider outage shrinks the
 * list. In `query` mode, 422 `{ error, code: 'providers-unavailable' }` when
 * EVERY provider failed; a normal 200 with zero candidates means they answered
 * with nothing. `seriesIds` mode stays best-effort (always 200).
 */
export async function POST(req: Request): Promise<NextResponse> {
  const ctx = await requireAdmin(req);
  if ('status' in ctx) {
    return NextResponse.json(
      { message: ctx.message, ...(ctx.status === 403 ? { code: 'forbidden' } : {}) },
      { status: ctx.status },
    );
  }

  let body: z.infer<typeof MatchCandidatesBody>;
  try {
    body = MatchCandidatesBody.parse(await req.json());
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof z.ZodError ? e.message : 'Invalid JSON body' },
      { status: 400 },
    );
  }

  if (body.query !== undefined) {
    try {
      const candidates = await candidatesFromQuery(body.contentType, body.query);
      return NextResponse.json({ candidates });
    } catch (e) {
      if (e instanceof ProvidersUnavailableError) {
        return NextResponse.json(
          {
            error: 'The metadata providers could not be reached. Try again in a moment.',
            code: 'providers-unavailable',
          },
          { status: 422 },
        );
      }
      throw e;
    }
  }

  const ids = body.seriesIds!;
  const rows = await getDb().select().from(series).where(inArray(series.id, ids));
  if (rows.length !== ids.length) {
    const found = new Set(rows.map((r) => r.id));
    const missing = ids.filter((id) => !found.has(id));
    return NextResponse.json(
      { error: `series ${missing.join(', ')} does not exist` },
      { status: 422 },
    );
  }
  if (rows.some((r) => r.contentType !== body.contentType)) {
    return NextResponse.json(
      { error: 'content type mismatch: selection does not match contentType' },
      { status: 422 },
    );
  }

  const candidates = await candidatesFromSelection(rows);
  return NextResponse.json({ candidates });
}
