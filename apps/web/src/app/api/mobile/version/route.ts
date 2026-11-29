import { NextResponse } from 'next/server';
import { LATEST_MOBILE_APP } from '@bookkeeprr/logic';
import { getLatestMobileVersion } from '@/server/mobile/latest-app';
import { MIN_SUPPORTED_MOBILE_VERSION, getCurrentServerVersion } from '@/server/mobile/version';

export const dynamic = 'force-dynamic';

/**
 * GET /api/mobile/version — anonymous. Drives the mobile update banner and
 * the boot-time version gate.
 * `app_latest` is the newest app build live in both stores (null when unknown).
 */
export async function GET(): Promise<NextResponse> {
  return NextResponse.json({
    current: getCurrentServerVersion(),
    min_supported: MIN_SUPPORTED_MOBILE_VERSION,
    app_latest: getLatestMobileVersion(),
    app_store_url: LATEST_MOBILE_APP.appStoreUrl,
    play_store_url: LATEST_MOBILE_APP.playStoreUrl,
  });
}
