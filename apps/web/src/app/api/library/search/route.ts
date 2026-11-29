import { type NextRequest, NextResponse } from 'next/server';
import { authenticateRequest } from '@/server/auth/session-middleware';
import { searchLibrary } from '@/server/db/library-search';
import { LibrarySearchQuery } from '@/server/openapi/schemas/library';

export const dynamic = 'force-dynamic';

/**
 * GET /api/library/search?q=&limit= - the global search palette's lookup over
 * what the user already has: series (titles, alternate titles, author),
 * collections (name, member authors) and library groups (name).
 *
 * Any credential works (session cookie, mobile Bearer, personal API key,
 * X-Api-Key). Reading progress is per user, so the system actor gets none.
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const auth = await authenticateRequest(req);
  if (auth.kind !== 'authenticated') {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const sp = req.nextUrl.searchParams;
  const parsed = LibrarySearchQuery.safeParse({
    q: sp.get('q') ?? undefined,
    limit: sp.get('limit') ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'invalid query', detail: parsed.error.issues[0]?.message },
      { status: 400 },
    );
  }

  const userId = auth.actor === 'system' ? null : auth.actor.userId;
  const body = await searchLibrary(parsed.data.q, { userId, limit: parsed.data.limit });
  return NextResponse.json(body);
}
