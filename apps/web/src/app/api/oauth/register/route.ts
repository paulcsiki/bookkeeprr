import { NextResponse } from 'next/server';
import { z } from 'zod';
import { extractClientIp } from '@/server/auth/forward-auth/peer';
import { registerClient } from '@/server/oauth/store';
import { registerGlobalLimiter, registerPerIpLimiter } from '@/server/oauth/rate-limit';
import { CORS, corsPreflight } from '@/server/oauth/cors';
import { validateRegistrationRedirectUri } from '@/server/oauth/redirect-uri';

export const dynamic = 'force-dynamic';

const httpsUrl = z
  .string()
  .max(2048)
  .refine((v) => {
    try {
      return new URL(v).protocol === 'https:';
    } catch {
      return false;
    }
  });

const Body = z.object({
  client_name: z.string().optional(),
  redirect_uris: z.array(z.string().max(2048)).min(1).max(10),
  client_uri: httpsUrl.optional(),
  logo_uri: httpsUrl.optional(),
  token_endpoint_auth_method: z.string().optional(),
  grant_types: z.array(z.string()).optional(),
  response_types: z.array(z.string()).optional(),
  scope: z.string().optional(),
});

function oauthError(status: number, error: string, description: string): NextResponse {
  return NextResponse.json(
    { error, error_description: description },
    { status, headers: { 'cache-control': 'no-store', ...CORS } },
  );
}

/** OPTIONS /api/oauth/register - CORS preflight for browser-based MCP clients. */
export function OPTIONS(): NextResponse {
  return corsPreflight();
}

/** POST /api/oauth/register - RFC 7591 dynamic client registration (public clients only). */
export async function POST(req: Request): Promise<NextResponse> {
  // Rightmost X-Forwarded-For entry: appended by our trusted proxy, unlike the
  // leftmost which the client controls. A global ceiling bounds abuse anyway.
  const ip = extractClientIp(req) ?? 'unknown';
  if (!registerPerIpLimiter.check(ip) || !registerGlobalLimiter.check('*')) {
    return oauthError(429, 'rate_limited', 'Too many registrations, try again later');
  }

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return oauthError(400, 'invalid_client_metadata', 'Body must be JSON');
  }
  const parsed = Body.safeParse(raw);
  if (!parsed.success) {
    return oauthError(400, 'invalid_client_metadata', 'Invalid registration metadata');
  }
  const b = parsed.data;

  if (b.token_endpoint_auth_method !== undefined && b.token_endpoint_auth_method !== 'none') {
    return oauthError(
      400,
      'invalid_client_metadata',
      'Only public clients are supported (token_endpoint_auth_method must be "none")',
    );
  }
  if (!b.redirect_uris.every(validateRegistrationRedirectUri)) {
    return oauthError(400, 'invalid_redirect_uri', 'One or more redirect_uris are not allowed');
  }

  const name = (b.client_name ?? '').trim().slice(0, 100);
  const clientName = name === '' ? 'Unnamed agent' : name;
  const row = await registerClient({
    clientName,
    redirectUris: b.redirect_uris,
    clientUri: b.client_uri ?? null,
    logoUri: b.logo_uri ?? null,
  });

  return NextResponse.json(
    {
      client_id: row.clientId,
      client_id_issued_at: Math.floor(Date.now() / 1000),
      client_name: clientName,
      redirect_uris: b.redirect_uris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    },
    { status: 201, headers: { 'cache-control': 'no-store', ...CORS } },
  );
}
