import { NextResponse } from 'next/server';
import { resolvePublicOrigin } from '@/server/oauth/public-url';
import { authorizationServerMetadata } from '@/server/oauth/metadata';

export const dynamic = 'force-dynamic';

/** GET /api/oauth/metadata/authorization-server - RFC 8414 document, anonymous. */
export async function GET(req: Request): Promise<NextResponse> {
  const origin = await resolvePublicOrigin(req);
  return NextResponse.json(authorizationServerMetadata(origin), {
    headers: { 'cache-control': 'no-store', 'access-control-allow-origin': '*' },
  });
}
