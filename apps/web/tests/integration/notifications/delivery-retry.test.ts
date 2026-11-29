import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { notificationsSetting } from '@/server/db/settings/notifications';
import { notify } from '@/server/notifications';
import {
  __setAppriseFetcherForTests,
  __resetAppriseForTests,
} from '@/server/notifications/apprise';
import {
  __setRetryBudgetForTests,
  __setRetryDelaysForTests,
  deliveryStatusSetting,
} from '@/server/notifications/delivery';
import { queryAuditEvents } from '@/server/db/audit';
import { GET as getSettings } from '@/app/api/settings/notifications/route';
import { insertUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';

const FAILURE = {
  kind: 'failure' as const,
  stage: 'grab' as const,
  series: null,
  release: null,
  error: { code: 'x', message: 'x' },
};

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  __setRetryDelaysForTests([0, 0, 0]);
  const defaults = await notificationsSetting.get();
  await notificationsSetting.set({ ...defaults, appriseUrl: 'http://a/x' });
});
afterEach(() => {
  __resetAppriseForTests();
  __setRetryDelaysForTests([1000, 2000, 4000]);
  __setRetryBudgetForTests(8000);
  h.cleanup();
});

describe('notification delivery', () => {
  it('stops retrying once the time budget is spent', async () => {
    __setRetryDelaysForTests([5, 5, 5]);
    __setRetryBudgetForTests(0);
    let calls = 0;
    __setAppriseFetcherForTests(async () => {
      calls++;
      return { ok: false, status: 503, text: async () => '' };
    });
    await notify(FAILURE);
    expect(calls).toBe(1);
  });

  it('retries a failing target and records success', async () => {
    let calls = 0;
    __setAppriseFetcherForTests(async () => {
      calls++;
      return calls < 3
        ? { ok: false, status: 503, text: async () => '' }
        : { ok: true, status: 200, text: async () => '' };
    });
    await notify(FAILURE);
    expect(calls).toBe(3);
    const status = await deliveryStatusSetting.get();
    expect(status.apprise.lastSuccessAt).not.toBeNull();
    expect(status.apprise.lastError).toBeNull();
  });

  it('gives up after 3 retries, audits it and shows the last error to admins', async () => {
    let calls = 0;
    __setAppriseFetcherForTests(async () => {
      calls++;
      return { ok: false, status: 500, text: async () => '' };
    });
    await notify(FAILURE);
    expect(calls).toBe(4);
    const { rows } = await queryAuditEvents({}, { limit: 10, offset: 0 });
    expect(rows.map((r) => r.action)).toContain('notification.failed');

    const admin = await insertUser({
      username: 'admin@example.com',
      passwordHash: 'h',
      role: 'admin',
      mustChangePassword: false,
    });
    const s = await createSession({ userId: admin.id, userAgent: null, ipAddress: null });
    const res = await getSettings(
      new Request('http://localhost/api/settings/notifications', {
        headers: { cookie: `bookkeeprr_session=${s.token}` },
      }),
    );
    const body = (await res.json()) as {
      deliveryStatus: { apprise: { lastError: string | null } };
    };
    expect(body.deliveryStatus.apprise.lastError).toBe('HTTP 500');
  });

  it('does not retry a 404 (a deleted webhook does not come back)', async () => {
    let calls = 0;
    __setAppriseFetcherForTests(async () => {
      calls++;
      return { ok: false, status: 404, text: async () => '' };
    });
    await notify(FAILURE);
    expect(calls).toBe(1);
  });
});
