import { NextResponse } from 'next/server';
import { CLOUD_FEATURES_ENABLED } from '@/lib/features';

/**
 * While the cloud feature is switched off (`CLOUD_FEATURES_ENABLED`), its API
 * routes answer 404 as if they did not exist, so nothing (an admin's API key,
 * an AI agent, a script) can register with a cloud service that is not
 * deployed. Returns the 404 response, or null when the feature is on.
 */
export function cloudFeatureOff(): NextResponse | null {
  if (CLOUD_FEATURES_ENABLED) return null;
  return NextResponse.json({ message: 'Not found' }, { status: 404 });
}
