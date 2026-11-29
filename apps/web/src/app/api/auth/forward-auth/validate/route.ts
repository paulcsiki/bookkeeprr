import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdmin } from '@/server/auth/require-admin';
import { isCidrValid, isIpInCidrList } from '@/server/auth/forward-auth/cidr';
import { extractPeerIp, extractClientIp } from '@/server/auth/forward-auth/peer';
import { forwardAuthSecretMatches } from '@/server/auth/forward-auth/middleware';
import { forwardAuthConfigSetting, hasForwardAuthSecret } from '@/server/db/settings/forward-auth';

export const dynamic = 'force-dynamic';

const Body = z.object({
  trustedProxies: z.array(z.string()),
  userHeader: z.string().min(1),
  // Optional shared-secret header to check. A blank or masked value falls back
  // to the stored secret, so the form can validate without re-typing it.
  secretHeaderName: z.string().max(256).optional(),
  secretValue: z.string().max(1024).optional(),
});

const MASK = '••••••••';

export async function POST(req: Request): Promise<NextResponse> {
  const ctx = await requireAdmin(req);
  if ('status' in ctx) {
    return NextResponse.json({ message: ctx.message }, { status: ctx.status });
  }

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ message: 'Invalid JSON body' }, { status: 400 });
  }
  const parsed = Body.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ message: 'Invalid request body' }, { status: 400 });
  }

  const invalidCidrs = parsed.data.trustedProxies.filter((c) => !isCidrValid(c));
  if (invalidCidrs.length > 0) {
    return NextResponse.json(
      { ready: false, error: 'invalid_cidr', invalidCidrs },
      { status: 422 },
    );
  }

  // The peer is the address that opened the TCP connection (stamped by the
  // server wrapper). It must be the proxy's own address; X-Forwarded-For plays
  // no part in the trust decision.
  const peer = extractPeerIp(req);
  const client = extractClientIp(req, parsed.data.trustedProxies);
  const headerValue = req.headers.get(parsed.data.userHeader);

  const peerInTrustedProxies = peer !== null && isIpInCidrList(peer, parsed.data.trustedProxies);
  const userHeaderPresent = headerValue !== null && headerValue.length > 0;

  const stored = await forwardAuthConfigSetting.get();
  const typed = parsed.data.secretValue ?? '';
  const secretCfg = {
    ...stored,
    secretHeaderName: (parsed.data.secretHeaderName ?? stored.secretHeaderName ?? '').trim(),
    secretValue: typed.length > 0 && typed !== MASK ? typed : (stored.secretValue ?? ''),
  };
  const secretHeaderRequired = hasForwardAuthSecret(secretCfg);
  const secretHeaderMatches = forwardAuthSecretMatches(req, secretCfg);

  return NextResponse.json({
    ready: peerInTrustedProxies && userHeaderPresent && secretHeaderMatches,
    peerIp: peer,
    clientIp: client,
    peerInTrustedProxies,
    userHeaderName: parsed.data.userHeader,
    userHeaderPresent,
    userHeaderValue: headerValue,
    secretHeaderRequired,
    secretHeaderMatches,
  });
}
