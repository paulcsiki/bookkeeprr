import { NextResponse } from 'next/server';
import { CORS, corsPreflight } from '@/server/oauth/cors';
import { revokeToken } from '@/server/oauth/store';

export const dynamic = 'force-dynamic';

/** OPTIONS /api/oauth/revoke - CORS preflight. */
export function OPTIONS(): NextResponse {
  return corsPreflight();
}

/**
 * POST /api/oauth/revoke - RFC 7009. Always 200, even for unknown tokens. Possession
 * of the token is the credential, so no further auth is required.
 */
export async function POST(req: Request): Promise<NextResponse> {
  let token: string | null = null;
  try {
    if ((req.headers.get('content-type') ?? '').includes('application/json')) {
      const raw = (await req.json()) as { token?: unknown };
      if (typeof raw?.token === 'string') token = raw.token;
    } else {
      token = new URLSearchParams(await req.text()).get('token');
    }
  } catch {
    // Malformed body: nothing to revoke.
  }
  if (token) await revokeToken(token);
  return new NextResponse(null, { status: 200, headers: { 'cache-control': 'no-store', ...CORS } });
}
