import { NextResponse } from 'next/server';
import { UserCreateBody as PostBody } from '@/server/openapi/schemas/users';
import { insertUser, listUsers } from '@/server/db/users';
import { hashPassword, validatePasswordPolicy } from '@/server/auth/password';
import { requireAdmin } from '@/server/auth/require-admin';
import { isDelegatedCredential } from '@/server/auth/session-middleware';
import { recordAuditEvent } from '@/server/audit/record';
import { extractPeerIp, extractClientIp } from '@/server/auth/forward-auth/peer';
import type { UserRow } from '@/server/db/schema';
import { avatarUrlFor } from '@/lib/avatar-url';

export const dynamic = 'force-dynamic';

function publicUser(
  u: UserRow,
): Omit<
  UserRow,
  | 'passwordHash'
  | 'totpSecretEncrypted'
  | 'totpRecoveryCodesHashed'
  | 'totpLastStep'
  | 'avatarUpdatedAt'
> {
  const {
    passwordHash: _passwordHash,
    totpSecretEncrypted: _totpSecretEncrypted,
    totpRecoveryCodesHashed: _totpRecoveryCodesHashed,
    totpLastStep: _totpLastStep,
    avatarUpdatedAt: _avatarUpdatedAt,
    ...rest
  } = u;
  return rest;
}

export async function GET(req: Request): Promise<NextResponse> {
  const ctx = await requireAdmin(req);
  if ('status' in ctx) return NextResponse.json({ message: ctx.message }, { status: ctx.status });
  const rows = await listUsers();
  // Expose the avatar as a URL (matching the SSR shape consumed by UsersList)
  // rather than the raw on-disk avatarPath.
  const users = rows.map((u) => {
    const { avatarPath: _avatarPath, ...rest } = publicUser(u);
    return { ...rest, avatarUrl: avatarUrlFor(u) };
  });
  return NextResponse.json({ users });
}

export async function POST(req: Request): Promise<NextResponse> {
  const ctx = await requireAdmin(req);
  if ('status' in ctx) return NextResponse.json({ message: ctx.message }, { status: ctx.status });

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ message: 'Invalid JSON body' }, { status: 400 });
  }
  const parsed = PostBody.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ message: 'Invalid request body' }, { status: 400 });
  }
  // A personal API key or AI agent is a delegated credential: it may add
  // members, but never mint another admin (a leaked credential would make
  // itself a way back in).
  const delegated = isDelegatedCredential(ctx.auth);
  if (delegated && parsed.data.role === 'admin') {
    return NextResponse.json(
      { message: 'Admins can only be created while signed in, not with an API key or agent.' },
      { status: 403 },
    );
  }
  const policy = validatePasswordPolicy(parsed.data.password);
  if (!policy.ok) {
    return NextResponse.json({ message: policy.reason }, { status: 400 });
  }
  try {
    const passwordHash = await hashPassword(parsed.data.password);
    const user = await insertUser({
      username: parsed.data.username,
      passwordHash,
      role: parsed.data.role,
      // Blank means no display name (stored as null, like the profile PATCH).
      displayName: parsed.data.displayName ? parsed.data.displayName : null,
      // Agent- and API-key-created accounts must always change the password
      // at first sign-in.
      mustChangePassword: delegated ? true : (parsed.data.mustChangePassword ?? true),
    });
    await recordAuditEvent({
      actor: { kind: 'user', userId: ctx.user.id, username: ctx.user.username },
      action: 'user.create',
      target: { kind: 'user', id: String(user.id) },
      metadata: { username: user.username, role: user.role },
      context: {
        peerIp: extractPeerIp(req),
        clientIp: extractClientIp(req),
        userAgent: req.headers.get('user-agent'),
      },
    });
    return NextResponse.json({ user: publicUser(user) }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('UNIQUE')) {
      return NextResponse.json(
        { message: 'An account with this email already exists' },
        { status: 409 },
      );
    }
    return NextResponse.json({ message: 'Failed to create user', detail: msg }, { status: 500 });
  }
}
