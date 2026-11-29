import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { getUser, insertUser, updateUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { generateApiKey } from '@/server/db/api-keys';
import { queryAuditEvents } from '@/server/db/audit';
import { POST } from '@/app/api/users/[id]/reset-two-factor/route';
import { expectShape } from '../../helpers/assert-spec';
import { UserOkResponse } from '@/server/openapi/schemas/users';
import { MessageResponse } from '@/server/openapi/schemas/common';

let h: SeedHandle;
let adminId: number;
let memberId: number;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  adminId = (
    await insertUser({
      username: 'admin@example.com',
      passwordHash: 'h',
      role: 'admin',
      mustChangePassword: false,
    })
  ).id;
  memberId = (
    await insertUser({
      username: 'hal@example.com',
      passwordHash: 'h',
      role: 'user',
      mustChangePassword: false,
    })
  ).id;
  await updateUser(memberId, {
    totpSecretEncrypted: 'JBSWY3DPEHPK3PXP',
    totpEnabledAt: new Date(),
    totpRecoveryCodesHashed: '[]',
    totpLastStep: 1,
  });
});
afterEach(() => h.cleanup());

const call = (headers: Record<string, string>, id = memberId) =>
  POST(
    new Request(`http://localhost/api/users/${id}/reset-two-factor`, { method: 'POST', headers }),
    {
      params: Promise.resolve({ id: String(id) }),
    },
  );

describe('POST /api/users/{id}/reset-two-factor', () => {
  it('refuses an admin resetting their own two-factor (needs the password in Account)', async () => {
    await updateUser(adminId, {
      totpSecretEncrypted: 'JBSWY3DPEHPK3PXP',
      totpEnabledAt: new Date(),
      totpRecoveryCodesHashed: '[]',
      totpLastStep: 1,
    });
    const s = await createSession({ userId: adminId, userAgent: null, ipAddress: null });
    const res = await call({ cookie: `bookkeeprr_session=${s.token}` }, adminId);
    expect(res.status).toBe(409);
    expect((await getUser(adminId))!.totpEnabledAt).not.toBeNull();
  });

  it('turns two-factor off and audits it', async () => {
    const s = await createSession({ userId: adminId, userAgent: null, ipAddress: null });
    const res = await call({ cookie: `bookkeeprr_session=${s.token}` });
    expect(res.status).toBe(200);
    await expectShape(UserOkResponse, res, 'POST /api/users/{id}/reset-two-factor');
    const u = (await getUser(memberId))!;
    expect(u.totpEnabledAt).toBeNull();
    expect(u.totpSecretEncrypted).toBeNull();
    expect(u.totpRecoveryCodesHashed).toBeNull();
    expect(u.credentialEpoch).toBeGreaterThan(0);
    const { rows: events } = await queryAuditEvents({}, { limit: 10, offset: 0 });
    expect(JSON.stringify(events)).toContain('totp.reset');

    const again = await call({ cookie: `bookkeeprr_session=${s.token}` });
    expect(again.status).toBe(409);
    await expectShape(MessageResponse, again, 'POST /api/users/{id}/reset-two-factor (409)');
  });

  it('refuses a personal API key with 403', async () => {
    const k = await generateApiKey(adminId, 'script');
    const res = await call({ authorization: `Bearer ${k.plaintext}` });
    expect(res.status).toBe(403);
    expect((await getUser(memberId))!.totpEnabledAt).not.toBeNull();
  });

  it('refuses a member with 403', async () => {
    const s = await createSession({ userId: memberId, userAgent: null, ipAddress: null });
    const res = await call({ cookie: `bookkeeprr_session=${s.token}` });
    expect(res.status).toBe(403);
  });
});
