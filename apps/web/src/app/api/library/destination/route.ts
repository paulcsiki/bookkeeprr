import { type NextRequest, NextResponse } from 'next/server';
import { authenticateRequest } from '@/server/auth/session-middleware';
import { getLibraryDir } from '@/server/content-type/paths';
import { LibraryDestinationQuery } from '@/server/openapi/schemas/library';

export const dynamic = 'force-dynamic';

/**
 * GET /api/library/destination?contentType= - the effective library directory
 * imports place a content type's files under (per-type library root override,
 * else `<media root>/<type folder>`). The add forms show it read-only, since the
 * server, not the client, decides where files go.
 *
 * Any credential works (session cookie, mobile Bearer, API key).
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const auth = await authenticateRequest(req);
  if (auth.kind !== 'authenticated') {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const parsed = LibraryDestinationQuery.safeParse({
    contentType: req.nextUrl.searchParams.get('contentType') ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'invalid query', detail: parsed.error.issues[0]?.message },
      { status: 400 },
    );
  }
  const { contentType } = parsed.data;
  return NextResponse.json({ contentType, dir: await getLibraryDir(contentType) });
}
