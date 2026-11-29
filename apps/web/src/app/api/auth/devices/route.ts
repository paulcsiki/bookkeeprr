import { NextResponse } from 'next/server';
import { authenticateForGate } from '@/server/auth/require-admin';
import { extractBearerToken } from '@/server/mobile/bearer-middleware';
import { listMobileDevicesForUser } from '@/server/mobile/tokens';

export const dynamic = 'force-dynamic';

/**
 * GET /api/auth/devices - the caller's paired phones (mobile app sign-ins),
 * one per live token. `current` marks the token a mobile caller used. Any
 * user credential; the X-Api-Key system actor has no user (401).
 */
export async function GET(req: Request): Promise<NextResponse> {
  const auth = await authenticateForGate(req);
  if (auth.kind !== 'authenticated' || auth.actor === 'system') {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }
  const bearer =
    auth.credential === 'mobile' ? extractBearerToken(req.headers.get('authorization')) : null;
  const rows = await listMobileDevicesForUser(auth.actor.userId, bearer);
  return NextResponse.json({
    devices: rows.map((d) => ({
      id: d.id,
      label: d.label,
      createdAt: d.createdAt.toISOString(),
      lastUsedAt: d.lastUsedAt?.toISOString() ?? null,
      expiresAt: d.expiresAt.toISOString(),
      current: d.current,
    })),
  });
}
