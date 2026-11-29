import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getUser, updateUser } from '@/server/db/users';
import { authenticateForGate } from '@/server/auth/require-admin';

export const dynamic = 'force-dynamic';

/**
 * The signed-in user: any user credential (session cookie, forward-auth,
 * mobile Bearer, personal API key, AI agent). The X-Api-Key system actor has
 * no user (401).
 */
async function resolveUserId(req: Request): Promise<number | null> {
  const auth = await authenticateForGate(req);
  if (auth.kind !== 'authenticated' || auth.actor === 'system') return null;
  const user = await getUser(auth.actor.userId);
  if (user === null || user.disabled) return null;
  return user.id;
}

export async function GET(req: Request): Promise<NextResponse> {
  const userId = await resolveUserId(req);
  if (userId === null) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  const user = await getUser(userId);
  return NextResponse.json({ version: user?.lastSeenChangelogVersion ?? null });
}

const PostBody = z.object({ version: z.string().min(1) });

export async function POST(req: Request): Promise<NextResponse> {
  const userId = await resolveUserId(req);
  if (userId === null) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ message: 'Invalid body' }, { status: 400 });
  }
  const parsed = PostBody.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ message: 'Invalid body' }, { status: 400 });
  await updateUser(userId, { lastSeenChangelogVersion: parsed.data.version });
  return NextResponse.json({ ok: true });
}
