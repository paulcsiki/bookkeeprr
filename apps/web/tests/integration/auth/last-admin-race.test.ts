import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { countActiveAdmins, insertUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { hashPassword } from '@/server/auth/password';
import { PATCH as patchById, DELETE as deleteById } from '@/app/api/users/[id]/route';
import { DELETE as deleteMe } from '@/app/api/auth/me/route';
import { withCookiesShim } from '../../helpers/cookies-shim';

let h: SeedHandle;
const PASSWORD = 'adminpass-long';

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
});
afterEach(() => h.cleanup());

async function admin(name: string): Promise<{ id: number; token: string }> {
  const u = await insertUser({
    username: `${name}@example.com`,
    passwordHash: await hashPassword(PASSWORD),
    role: 'admin',
    mustChangePassword: false,
  });
  const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
  return { id: u.id, token: s.token };
}

function req(method: string, token: string, body?: unknown): Request {
  return withCookiesShim(
    new Request('http://localhost/api/x', {
      method,
      headers: { 'content-type': 'application/json', cookie: `bookkeeprr_session=${token}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
}

const ctx = (id: number) => ({ params: Promise.resolve({ id: String(id) }) });

describe('last enabled admin, under concurrent requests', () => {
  it('two admins demoting each other at once leave one admin', async () => {
    const a = await admin('a');
    const b = await admin('b');
    const res = await Promise.all([
      patchById(req('PATCH', a.token, { role: 'user' }), ctx(b.id)),
      patchById(req('PATCH', b.token, { role: 'user' }), ctx(a.id)),
    ]);
    expect(res.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await countActiveAdmins()).toBe(1);
  });

  it('two admins disabling each other at once leave one admin', async () => {
    const a = await admin('a');
    const b = await admin('b');
    const res = await Promise.all([
      patchById(req('PATCH', a.token, { disabled: true }), ctx(b.id)),
      patchById(req('PATCH', b.token, { disabled: true }), ctx(a.id)),
    ]);
    expect(res.map((r) => r.status)).toContain(409);
    expect(await countActiveAdmins()).toBe(1);
  });

  it('two admins deleting their own accounts at once leave one admin', async () => {
    const a = await admin('a');
    const b = await admin('b');
    const res = await Promise.all([
      deleteMe(req('DELETE', a.token, { currentPassword: PASSWORD })),
      deleteMe(req('DELETE', b.token, { currentPassword: PASSWORD })),
    ]);
    expect(res.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await countActiveAdmins()).toBe(1);
  });

  it('three admins removing each other at once still leave an admin', async () => {
    const a = await admin('a');
    const b = await admin('b');
    const c = await admin('c');
    // a deletes c, b deletes itself and c demotes a, all at once: whatever
    // interleaves, an enabled admin remains.
    const res = await Promise.all([
      deleteById(req('DELETE', a.token), ctx(c.id)),
      deleteMe(req('DELETE', b.token, { currentPassword: PASSWORD })),
      patchById(req('PATCH', c.token, { role: 'user' }), ctx(a.id)),
    ]);
    expect(res.every((r) => [200, 204, 401, 403, 404, 409].includes(r.status))).toBe(true);
    expect(await countActiveAdmins()).toBeGreaterThanOrEqual(1);
  });
});
