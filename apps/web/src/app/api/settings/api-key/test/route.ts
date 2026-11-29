import { NextResponse } from 'next/server';
import { apiKeySetting, isApiKeyEnabled } from '@/server/db/settings/api-key';
import { apiKeyMatches } from '@/server/readarr/auth';

export const dynamic = 'force-dynamic';

export async function POST(req: Request): Promise<NextResponse> {
  const provided = req.headers.get('x-api-key');
  const cfg = await apiKeySetting.get();
  if (!isApiKeyEnabled(cfg)) {
    // With no instance key the gate refuses every X-Api-Key request, so a
    // test cannot succeed either.
    return NextResponse.json({ ok: false, error: 'no API key is enabled' }, { status: 401 });
  }
  if (apiKeyMatches(provided, cfg.key ?? '')) {
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ ok: false, error: 'key mismatch' }, { status: 401 });
}
