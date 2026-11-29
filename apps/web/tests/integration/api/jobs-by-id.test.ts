import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { enqueueJob } from '@/server/db/jobs';
import { GET } from '@/app/api/jobs/[id]/route';
import { expectShape } from '../../helpers/assert-spec';
import { ErrorResponse, MessageResponse } from '@/server/openapi/schemas/common';
import { JobRow } from '@/server/openapi/schemas/jobs';
import { sessionCookie } from '../helpers/sessions';

let h: SeedHandle;
let admin: string;
beforeEach(async () => {
  h = await seedDb();
  admin = await sessionCookie('admin');
});

const get = (id: string, cookie: string | null = admin) =>
  GET(new Request('http://x/api/jobs/' + id, { headers: cookie ? { cookie } : {} }), {
    params: Promise.resolve({ id }),
  });
afterEach(() => h.cleanup());

describe('GET /api/jobs/[id]', () => {
  it('returns the job row', async () => {
    const jobId = await enqueueJob('library_scan', { rootPath: '/tmp/x' });
    const res = await get(String(jobId));
    expect(res.status).toBe(200);
    await expectShape(JobRow, res, 'GET /api/jobs/{id}');
    const body = (await res.json()) as { id: number; status: string; kind: string };
    expect(body.id).toBe(jobId);
    expect(body.status).toBe('pending');
    expect(body.kind).toBe('library_scan');
  });

  it('404 when job id does not exist', async () => {
    const res = await get('99999');
    expect(res.status).toBe(404);
    await expectShape(ErrorResponse, res, 'GET /api/jobs/{id}');
  });

  it('400 when id is not a positive integer', async () => {
    const res = await get('abc');
    expect(res.status).toBe(400);
    await expectShape(ErrorResponse, res, 'GET /api/jobs/{id}');
  });

  it('400 when id contains non-digit characters (e.g., "1abc")', async () => {
    const res = await get('1abc');
    expect(res.status).toBe(400);
    await expectShape(ErrorResponse, res, 'GET /api/jobs/{id}');
  });

  it('is admin only: 403 for a member, 401 signed out', async () => {
    const jobId = await enqueueJob('library_scan', { rootPath: '/tmp/x' });
    const member = await sessionCookie('user');
    const res = await get(String(jobId), member);
    expect(res.status).toBe(403);
    await expectShape(MessageResponse, res, 'GET /api/jobs/{id} (403)');
    expect((await get(String(jobId), null)).status).toBe(401);
  });
});
