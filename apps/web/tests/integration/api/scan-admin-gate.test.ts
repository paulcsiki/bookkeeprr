/**
 * "Import from disk" reads arbitrary host folders and creates series from what
 * it finds, so every scan route is admin-only, like /api/library/import*.
 * Members get 403 (never 401, so the mobile app does not sign them out).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { sessionCookie } from '../helpers/sessions';
import { expectShape } from '../../helpers/assert-spec';
import { MessageResponse } from '@/server/openapi/schemas/common';
import { insertScanMatch, getScanMatchByPath } from '@/server/db/scan-matches';
import { listJobsByKind } from '@/server/db/jobs';
import { dirHash } from '@/lib/dir-hash';
import { POST as scanStart } from '@/app/api/scan/route';
import { GET as scanGroups } from '@/app/api/scan/groups/route';
import { POST as groupMatch } from '@/app/api/scan/groups/[dirHash]/match/route';
import { POST as groupConfirm } from '@/app/api/scan/groups/[dirHash]/confirm/route';
import { POST as groupReject } from '@/app/api/scan/groups/[dirHash]/reject/route';

let h: SeedHandle;
let member: string;
const DIR = '/media/comics/Gate';

beforeEach(async () => {
  h = await seedDb();
  member = await sessionCookie('user', 'member');
  await insertScanMatch({ filePath: `${DIR}/v01.cbz` });
});
afterEach(() => h.cleanup());

function req(cookie: string | null, body?: unknown): Request {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (cookie !== null) headers.cookie = cookie;
  return new Request('http://x/api/scan', {
    method: body === undefined ? 'GET' : 'POST',
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const group = { params: Promise.resolve({ dirHash: dirHash(DIR) }) };

const cases: Array<[string, (cookie: string | null) => Promise<Response>]> = [
  ['POST /api/scan', (c) => scanStart(req(c, { rootPath: '/etc' }))],
  ['GET /api/scan/groups', (c) => scanGroups(req(c))],
  ['POST /api/scan/groups/{dirHash}/match', (c) => groupMatch(req(c, { anilistId: 1 }), group)],
  ['POST /api/scan/groups/{dirHash}/confirm', (c) => groupConfirm(req(c, {}), group)],
  ['POST /api/scan/groups/{dirHash}/reject', (c) => groupReject(req(c, {}), group)],
];

describe.each(cases)('%s is admin-only', (hint, call) => {
  it('403 for a member, 401 signed out, and nothing changes', async () => {
    const forbidden = await call(member);
    expect(forbidden.status).toBe(403);
    await expectShape(MessageResponse, forbidden, hint);
    const anon = await call(null);
    expect(anon.status).toBe(401);
    await expectShape(MessageResponse, anon, hint);
    expect(await listJobsByKind('library_scan')).toHaveLength(0);
    expect((await getScanMatchByPath(`${DIR}/v01.cbz`))?.status).toBe('pending');
  });
});
