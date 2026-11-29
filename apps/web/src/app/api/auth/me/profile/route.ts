import { NextResponse, type NextRequest } from 'next/server';
import { MeProfilePatchBody as Body } from '@/server/openapi/schemas/auth';
import { getUser, updateUser } from '@/server/db/users';
import { authenticateRequest } from '@/server/auth/session-middleware';
import { recordAuditEvent } from '@/server/audit/record';
import { auditActor, auditContext } from '@/server/audit/request';
import { emailProblem, isValidEmail } from '@/lib/email';

export const dynamic = 'force-dynamic';

export async function PATCH(req: NextRequest): Promise<NextResponse> {
  // Any user credential works: session cookie (web), bearer token (mobile) or
  // an in-process MCP agent. The 'system' X-Api-Key actor has no user.
  const auth = await authenticateRequest(req);
  if (auth.kind !== 'authenticated' || auth.actor === 'system') {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }
  const user = await getUser(auth.actor.userId);
  if (user === null || user.disabled)
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ message: 'Invalid JSON body' }, { status: 400 });
  }
  const parsed = Body.safeParse(raw);
  if (!parsed.success)
    return NextResponse.json({ message: 'Invalid request body' }, { status: 400 });

  const patch: { displayName?: string | null; email?: string | null } = {};
  if (parsed.data.displayName !== undefined) {
    patch.displayName = parsed.data.displayName.length > 0 ? parsed.data.displayName : null;
  }
  if (parsed.data.email !== undefined) {
    const e = parsed.data.email;
    if (e.length === 0) {
      patch.email = null;
    } else if (!isValidEmail(e)) {
      return NextResponse.json({ message: emailProblem(e) }, { status: 400 });
    } else {
      patch.email = e;
    }
  }
  await updateUser(user.id, patch);

  await recordAuditEvent({
    actor: await auditActor(req),
    action: 'profile.update',
    target: { kind: 'user', id: String(user.id) },
    metadata: { fields: Object.keys(parsed.data) },
    context: auditContext(req),
  });

  const fresh = await getUser(user.id);
  return NextResponse.json({
    user: {
      id: fresh!.id,
      username: fresh!.username,
      displayName: fresh!.displayName,
      email: fresh!.email,
      role: fresh!.role,
    },
  });
}
