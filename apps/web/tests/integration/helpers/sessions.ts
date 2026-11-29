import { insertUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { hashPassword } from '@/server/auth/password';

/** Insert a user with this role and return a session cookie header for them. */
export async function sessionCookie(
  role: 'admin' | 'user',
  username: string = role === 'admin' ? 'admin' : 'plain',
): Promise<string> {
  const user = await insertUser({
    username,
    passwordHash: await hashPassword('hunter22'),
    role,
    mustChangePassword: false,
  });
  const s = await createSession({ userId: user.id, userAgent: null, ipAddress: null });
  return `bookkeeprr_session=${s.token}`;
}

/** A request carrying this cookie (omit it for a signed-out request). */
export function requestWith(
  cookie: string | null,
  init: { method?: string; body?: unknown } = {},
): Request {
  const headers: Record<string, string> = {};
  if (cookie !== null) headers.cookie = cookie;
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  return new Request('http://t', {
    method: init.method ?? 'GET',
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}
