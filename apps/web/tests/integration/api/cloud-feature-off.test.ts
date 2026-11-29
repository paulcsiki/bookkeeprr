import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { sessionCookie } from '../helpers/sessions';
import { CLOUD_FEATURES_ENABLED } from '@/lib/features';
import { GET as getCloud } from '@/app/api/settings/cloud/route';
import { POST as connect } from '@/app/api/settings/cloud/connect/route';
import { POST as disconnect } from '@/app/api/settings/cloud/disconnect/route';
import { GET as terms } from '@/app/api/settings/cloud/terms/route';

let h: SeedHandle;
let admin: string;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  admin = await sessionCookie('admin');
});
afterEach(() => h.cleanup());

describe('cloud routes while the cloud feature is off', () => {
  it('answer 404 even to an admin', async () => {
    expect(CLOUD_FEATURES_ENABLED).toBe(false);
    const req = (method = 'GET') =>
      new Request('http://localhost/api/settings/cloud', {
        method,
        headers: { cookie: admin, 'content-type': 'application/json' },
        ...(method === 'POST' ? { body: '{}' } : {}),
      });
    for (const res of [
      await getCloud(req()),
      await terms(req()),
      await connect(req('POST')),
      await disconnect(req('POST')),
    ]) {
      expect(res.status).toBe(404);
    }
  });
});
