import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { setupTokenRequired } from '@/server/first-run/setup-token';
import type { AuthMode } from '@bookkeeprr/types';
import { getCurrentServerVersion } from '@/server/mobile/version';
import { loadOidcConfig } from '@/server/auth/oidc/client';
import {
  forwardAuthConfigSetting,
  isForwardAuthConfigured,
} from '@/server/db/settings/forward-auth';
import { cloudSettings } from '@/server/db/settings/cloud';
import { firstRunCompleteSetting } from '@/server/db/settings/first-run';
import { localLoginDisabledFor } from '@/server/db/settings/oidc';
import { countUsers } from '@/server/db/users';

export const dynamic = 'force-dynamic';

/**
 * GET /api/mobile/handshake — anonymous. The mobile client calls this
 * during onboarding to validate the entered server URL and learn which
 * auth modes are available. `setup_required` is true until the first-run
 * wizard completes, so the app can send the user to set the server up.
 * `admin_exists` tells a server with no account yet (first-admin setup on
 * the phone) from one whose wizard was simply never finished (sign in).
 */
export async function GET(): Promise<NextResponse> {
  const modes: AuthMode[] = [];

  const oidcCfg = await loadOidcConfig();
  // SSO only: password sign-in is turned off, so don't offer it.
  if (oidcCfg === null || !localLoginDisabledFor(oidcCfg)) {
    modes.push('password');
  }
  if (oidcCfg !== null) {
    modes.push('oidc');
  }

  const fwdCfg = await forwardAuthConfigSetting.get();
  if (isForwardAuthConfigured(fwdCfg)) {
    modes.push('forward_auth');
  }

  const cloud = await cloudSettings.get();
  const pushEnabled = cloud.enabled === true && cloud.tenantId !== null;

  return NextResponse.json({
    server_version: getCurrentServerVersion(),
    supported_auth_modes: modes,
    brand: 'bookkeeprr',
    push_enabled: pushEnabled,
    setup_required: !(await firstRunCompleteSetting.get()),
    admin_exists: (await countUsers()) > 0,
    // First-admin setup must send the BOOKKEEPRR_SETUP_TOKEN (`setupToken`).
    setup_token_required: setupTokenRequired(),
    // A stable id for this server, the same at every address it is reached by
    // (LAN, tailnet, https). Derived one-way from the install id, so it never
    // reveals the cloud identity. Lets the app key per-server data.
    server_id: createHash('sha256')
      .update(`bookkeeprr-server-id:${cloud.installUuid}`)
      .digest('hex')
      .slice(0, 32),
  });
}
