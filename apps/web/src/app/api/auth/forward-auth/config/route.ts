import { NextResponse } from 'next/server';
import { ForwardAuthConfigPatchBody as PatchBody } from '@/server/openapi/schemas/auth';
import { requireAdmin } from '@/server/auth/require-admin';
import { ownCredentialRefusal } from '@/server/auth/session-middleware';
import {
  forwardAuthConfigSetting,
  hasForwardAuthSecret,
  type ForwardAuthConfig,
} from '@/server/db/settings/forward-auth';
import { forwardAuthSecretMatches } from '@/server/auth/forward-auth/middleware';
import { isCidrValid, isIpInCidrList } from '@/server/auth/forward-auth/cidr';
import {
  activeUntrustedProxyWarning,
  extractPeerIp,
  extractClientIp,
} from '@/server/auth/forward-auth/peer';
import { recordAuditEvent } from '@/server/audit/record';
import { shallowDiff } from '@/server/audit/diff';

export const dynamic = 'force-dynamic';

const MASK = '••••••••';

/** The config as returned to clients: the shared secret is never echoed. */
function maskedView(cfg: ForwardAuthConfig): ForwardAuthConfig {
  return {
    ...cfg,
    secretHeaderName: cfg.secretHeaderName ?? '',
    secretValue: (cfg.secretValue ?? '').length > 0 ? MASK : '',
  };
}

export async function GET(req: Request): Promise<NextResponse> {
  const ctx = await requireAdmin(req);
  if ('status' in ctx) {
    return NextResponse.json({ message: ctx.message }, { status: ctx.status });
  }
  const cfg = await forwardAuthConfigSetting.get();
  // Shown until the proxy is trusted (or the server restarts).
  const proxyWarning = activeUntrustedProxyWarning(cfg.trustedProxies);
  return NextResponse.json({ config: maskedView(cfg), proxyWarning });
}

export async function PATCH(req: Request): Promise<NextResponse> {
  const ctx = await requireAdmin(req);
  if ('status' in ctx) {
    return NextResponse.json({ message: ctx.message }, { status: ctx.status });
  }
  // Forward-auth decides who can sign in as anyone via a header (trusted
  // proxies, user header, shared secret, allowed and admin groups). Only the
  // admin's own sign-in may change it, never a personal API key or AI agent.
  const refused = ownCredentialRefusal(
    ctx.auth,
    'Reverse-proxy sign-in settings can only be changed while signed in, not with an API key or agent.',
  );
  if (refused !== null) return refused;

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ message: 'Invalid JSON body' }, { status: 400 });
  }
  const parsed = PatchBody.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ message: 'Invalid request body' }, { status: 400 });
  }

  const current = await forwardAuthConfigSetting.get();
  const patch = parsed.data;

  const nextCidrs = patch.trustedProxies ?? current.trustedProxies;
  const invalidCidrs = nextCidrs.filter((c) => !isCidrValid(c));
  if (invalidCidrs.length > 0) {
    return NextResponse.json({ error: 'invalid_cidr', invalidCidrs }, { status: 422 });
  }

  // Shared secret: "" (or the mask) keeps the stored value, null clears it
  // together with its header name, anything else rotates it.
  let nextSecret = current.secretValue ?? '';
  let nextSecretHeader = patch.secretHeaderName ?? current.secretHeaderName ?? '';
  if (patch.secretValue === null) {
    nextSecret = '';
    nextSecretHeader = '';
  } else if (
    typeof patch.secretValue === 'string' &&
    patch.secretValue.length > 0 &&
    patch.secretValue !== MASK
  ) {
    nextSecret = patch.secretValue;
  }
  nextSecretHeader = nextSecretHeader.trim();
  if (nextSecretHeader.length > 0 !== nextSecret.length > 0) {
    return NextResponse.json(
      {
        message:
          nextSecretHeader.length > 0
            ? 'Set a shared secret value for the secret header'
            : 'Set the header name the shared secret is sent in',
      },
      { status: 400 },
    );
  }

  const merged: ForwardAuthConfig = {
    ...current,
    ...patch,
    secretHeaderName: nextSecretHeader,
    secretValue: nextSecret,
  };

  // Enable transition guard: false → true MUST satisfy current-request validation.
  if (merged.enabled && !current.enabled) {
    const peer = extractPeerIp(req);
    const client = extractClientIp(req);
    const headerValue = req.headers.get(merged.userHeader);
    const peerInTrustedProxies = peer !== null && isIpInCidrList(peer, merged.trustedProxies);
    const userHeaderPresent = headerValue !== null && headerValue.length > 0;
    const secretHeaderRequired = hasForwardAuthSecret(merged);
    const secretHeaderMatches = forwardAuthSecretMatches(req, merged);
    if (!peerInTrustedProxies || !userHeaderPresent || !secretHeaderMatches) {
      return NextResponse.json(
        {
          ready: false,
          peerIp: peer,
          clientIp: client,
          peerInTrustedProxies,
          userHeaderName: merged.userHeader,
          userHeaderPresent,
          userHeaderValue: headerValue,
          secretHeaderRequired,
          secretHeaderMatches,
        },
        { status: 422 },
      );
    }
  }

  await forwardAuthConfigSetting.set(merged);
  await recordAuditEvent({
    actor: { kind: 'user', userId: ctx.user.id, username: ctx.user.username },
    action: 'settings.update',
    target: { kind: 'settings', id: 'forward-auth-config' },
    metadata: {
      changedFields: shallowDiff(
        current as unknown as Record<string, unknown>,
        merged as unknown as Record<string, unknown>,
      ),
    },
    context: {
      peerIp: extractPeerIp(req),
      clientIp: extractClientIp(req),
      userAgent: req.headers.get('user-agent'),
    },
  });
  return NextResponse.json({ config: maskedView(merged) });
}
