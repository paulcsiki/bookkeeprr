import { NextResponse } from 'next/server';
import { extractClientIp } from '@/server/auth/forward-auth/peer';
import { CORS, corsPreflight } from '@/server/oauth/cors';
import { tokenLimiter } from '@/server/oauth/rate-limit';
import { resolvePublicOrigin } from '@/server/oauth/public-url';
import { handleTokenRequest } from '@/server/oauth/token-endpoint';

export const dynamic = 'force-dynamic';

const HEADERS = { 'cache-control': 'no-store', pragma: 'no-cache', ...CORS };

function fail(status: number, error: string, description: string): NextResponse {
  return NextResponse.json({ error, error_description: description }, { status, headers: HEADERS });
}

/** OPTIONS /api/oauth/token - CORS preflight. */
export function OPTIONS(): NextResponse {
  return corsPreflight();
}

/**
 * POST /api/oauth/token - OAuth token endpoint. Unauthenticated by design (public
 * clients + PKCE); the code or refresh token is the credential.
 */
export async function POST(req: Request): Promise<NextResponse> {
  const ip = extractClientIp(req) ?? 'unknown';
  if (!tokenLimiter.check(ip)) {
    return fail(429, 'invalid_request', 'rate limited');
  }

  const form = new URLSearchParams();
  try {
    if ((req.headers.get('content-type') ?? '').includes('application/json')) {
      const raw: unknown = await req.json();
      if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('shape');
      for (const [k, v] of Object.entries(raw)) {
        if (typeof v === 'string') form.set(k, v);
      }
    } else {
      new URLSearchParams(await req.text()).forEach((v, k) => form.set(k, v));
    }
  } catch {
    return fail(400, 'invalid_request', 'Malformed request body');
  }

  const result = await handleTokenRequest(form, await resolvePublicOrigin(req));
  return NextResponse.json(result.body, { status: result.status, headers: HEADERS });
}
