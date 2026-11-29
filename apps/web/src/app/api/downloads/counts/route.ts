import { NextResponse } from 'next/server';
import { countDownloadsForBadge } from '@/server/db/downloads';

export const dynamic = 'force-dynamic';

// Authentication is enforced by the proxy gate (src/proxy.ts) like the rest of
// /api/*; it accepts session cookies and Bearer tokens.
export async function GET(): Promise<Response> {
  return NextResponse.json(await countDownloadsForBadge(new Date()));
}
