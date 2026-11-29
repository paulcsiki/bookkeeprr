import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { GET } from '@/app/api/jobs/route';
import { insertUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { hashPassword } from '@/server/auth/password';
import { enqueueJob } from '@/server/db/jobs';
import { expectShape } from '../../helpers/assert-spec';
import { MessageResponse } from '@/server/openapi/schemas/common';
import { JobsListResponse } from '@/server/openapi/schemas/jobs';

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb();
});
afterEach(() => h.cleanup());

async function cookie(role: 'admin' | 'user'): Promise<string> {
  const u = await insertUser({
    username: role === 'admin' ? 'admin' : 'bob',
    passwordHash: await hashPassword('hunter22-correct'),
    role,
    mustChangePassword: false,
  });
  const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
  return `bookkeeprr_session=${s.token}`;
}

describe('GET /api/jobs', () => {
  it('lists user-facing jobs newest first, without background kinds or payloads', async () => {
    const scan = await enqueueJob('library_scan', { rootPath: '/tmp/x' });
    await enqueueJob('qbt_watch', {});
    await enqueueJob('indexer_poll', {});
    const rename = await enqueueJob('library_rename_all', {});
    const res = await GET(
      new Request('http://x/api/jobs', { headers: { cookie: await cookie('admin') } }),
    );
    expect(res.status).toBe(200);
    await expectShape(JobsListResponse, res, 'GET /api/jobs');
    const body = (await res.json()) as { jobs: Record<string, unknown>[] };
    expect(body.jobs.map((j) => j.id)).toEqual([rename, scan]);
    expect(body.jobs[0]).not.toHaveProperty('payloadJson');
    expect(body.jobs[0]).toMatchObject({ kind: 'library_rename_all', status: 'pending' });
  });

  it('403 for a member', async () => {
    const res = await GET(
      new Request('http://x/api/jobs', { headers: { cookie: await cookie('user') } }),
    );
    expect(res.status).toBe(403);
    await expectShape(MessageResponse, res, 'GET /api/jobs');
  });

  it('401 without a session', async () => {
    const res = await GET(new Request('http://x/api/jobs'));
    expect(res.status).toBe(401);
    await expectShape(MessageResponse, res, 'GET /api/jobs');
  });
});
