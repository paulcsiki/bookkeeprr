import { NextResponse } from 'next/server';
import { resolvePublicOrigin } from '@/server/oauth/public-url';
import { protectedResourceMetadata } from '@/server/oauth/metadata';

export const dynamic = 'force-dynamic';

/** GET /api/oauth/metadata/protected-resource - RFC 9728 document, anonymous. */
export async function GET(req: Request): Promise<NextResponse> {
  const origin = await resolvePublicOrigin(req);
  return NextResponse.json(protectedResourceMetadata(origin), {
    headers: { 'cache-control': 'no-store', 'access-control-allow-origin': '*' },
  });
}
