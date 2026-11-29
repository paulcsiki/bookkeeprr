import { NextResponse } from 'next/server';
import { authenticateBearer } from '@/server/mobile/bearer-middleware';
import { unregisterPushDevice } from '@/server/mobile/push-unregister';

export const dynamic = 'force-dynamic';

interface Ctx {
  params: Promise<{ deviceToken: string }>;
}

/**
 * DELETE /api/mobile/push/register/{deviceToken} — bearer-only.
 * Removes the device registration locally and, when cloud is enabled,
 * also unregisters it on the cloud side. Cloud failures are non-fatal:
 * the local row is always removed so the client can confidently treat
 * the device as deregistered.
 */
export async function DELETE(req: Request, ctx: Ctx): Promise<NextResponse> {
  const auth = await authenticateBearer(req);
  if (auth.kind !== 'authenticated') {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const { deviceToken: rawToken } = await ctx.params;
  await unregisterPushDevice(auth.user.id, decodeURIComponent(rawToken));
  return new NextResponse(null, { status: 204 });
}
