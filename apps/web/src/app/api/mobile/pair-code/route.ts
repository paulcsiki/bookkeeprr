import { NextResponse } from 'next/server';
import { authenticateRequest, ownCredentialRefusal } from '@/server/auth/session-middleware';
import { getUser } from '@/server/db/users';
import {
  createExchangeCode,
  deleteUnredeemedCode,
  pruneExpiredExchangeCodes,
  PAIR_CODE_TTL_MS,
} from '@/server/mobile/exchange-codes';
import { PairCodeBody } from '@/server/openapi/schemas/auth';
import { recordAuditEvent } from '@/server/audit/record';
import { auditContext } from '@/server/audit/request';
import { logger } from '@/server/logger';
import { denyIfAgent } from '@/server/mcp/deny-agent';

export const dynamic = 'force-dynamic';

/**
 * POST /api/mobile/pair-code
 *
 * Mints a single-use pairing code for the authenticated user. The webapp
 * renders it into a QR code alongside the server URL; the phone scans it and
 * redeems it at POST /api/mobile/exchange for a normal bearer + refresh pair.
 *
 * Only the user's own sign-in works (session cookie, forward-auth, mobile
 * Bearer token). A personal API key or an AI agent is refused with 403: the
 * code redeems for a mobile Bearer token, which the two-factor routes accept,
 * so a key must not be laundered into one. The 'system' X-Api-Key actor has
 * no user to bind a code to, so it gets 401.
 *
 * Optional JSON body `{ replaces?: string }`: "Regenerate" passes the code it
 * is replacing so that exact code stops working. Only an unredeemed code owned
 * by this same user is revoked; anything else is silently ignored and the
 * mint still succeeds. An absent, empty, malformed or invalid body is treated
 * as `{}` so older clients that send no body keep working.
 */
export async function POST(req: Request): Promise<NextResponse> {
  const denied = denyIfAgent();
  if (denied !== null) return denied;
  const auth = await authenticateRequest(req as Parameters<typeof authenticateRequest>[0]);
  if (auth.kind !== 'authenticated' || auth.actor === 'system') {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const refused = ownCredentialRefusal(
    auth,
    'A pairing code can only be made while signed in, not with an API key or agent.',
  );
  if (refused !== null) return refused;
  const user = await getUser(auth.actor.userId);
  if (user === null || user.disabled) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  // A temporary password must be replaced before it can be turned into a
  // long-lived mobile credential. The proxy already refuses these sessions;
  // this is the route's own check in case it is ever reached another way.
  if (user.mustChangePassword) {
    return NextResponse.json({ message: 'must_change_password' }, { status: 403 });
  }

  // Opportunistic GC, same as the exchange route does.
  await pruneExpiredExchangeCodes();

  const replaces = await readReplaces(req);
  const replaced = replaces !== undefined && (await revokeReplacedCode(user.id, replaces));

  // `expires_at` is computed from the same TTL a hair before the row is
  // written, so the reported expiry is marginally EARLIER than the row's.
  // That skew is in the safe direction: the client refreshes slightly early.
  const expiresAt = new Date(Date.now() + PAIR_CODE_TTL_MS);
  const code = await createExchangeCode(user.id, { ttlMs: PAIR_CODE_TTL_MS });

  // This mints a full-account credential (whoever redeems the code signs in
  // as this user), obtainable simply by photographing the screen, so a mint
  // must leave an audit trail like every other credential operation in this
  // codebase (apikey.create, apikey.revoke, session.revoke_all, login
  // success). Built directly from the resolved `user` rather than
  // `auditActor(req)`, since this route accepts forward-auth and API-key
  // credentials too, not just the session cookie `auditActor` reads. Never
  // log the code itself, not even truncated - only its non-secret expiry.
  await recordAuditEvent({
    actor: { kind: 'user', userId: user.id, username: user.username },
    action: 'mobile.pair_code_mint',
    target: { kind: 'user', id: String(user.id) },
    metadata: { expiresAt: expiresAt.toISOString(), ...(replaced ? { replaced: true } : {}) },
    context: auditContext(req),
  });

  return NextResponse.json({ code, expires_at: expiresAt.toISOString() });
}

/** Bodies larger than this are ignored (treated as `{}`) without buffering
 *  them; a real body is a single short code. */
const MAX_BODY_BYTES = 4096;

/**
 * Revoking the replaced code is best effort: a failure must never block the
 * mint. The warning deliberately omits the code value.
 */
async function revokeReplacedCode(userId: number, code: string): Promise<boolean> {
  try {
    return await deleteUnredeemedCode(userId, code);
  } catch (err) {
    logger().warn(
      { userId, err: err instanceof Error ? err.message : String(err) },
      'pair-code: revoking the replaced code failed; minting anyway',
    );
    return false;
  }
}

/** Read at most MAX_BODY_BYTES of the body; null when it is larger. */
async function readBoundedText(req: Request): Promise<string | null> {
  const declared = Number(req.headers.get('content-length') ?? '0');
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return null;
  if (req.body === null) return '';
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

/** The `replaces` field of the optional body, or undefined for any body that
 *  is absent, oversized, not JSON, or does not validate. Never rejects the
 *  request. */
async function readReplaces(req: Request): Promise<string | undefined> {
  let raw: unknown;
  try {
    const text = await readBoundedText(req);
    if (text === null) return undefined;
    raw = text.trim() === '' ? {} : JSON.parse(text);
  } catch {
    return undefined;
  }
  const parsed = PairCodeBody.safeParse(raw);
  return parsed.success ? parsed.data.replaces : undefined;
}
