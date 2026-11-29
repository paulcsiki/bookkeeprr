/**
 * Readarr-compatible writes follow the native series rules. Adding an author
 * or a book (POST /author, POST /book) is open to every signed-in user, like
 * POST /api/series. Changing or deleting them and running commands is
 * admin-only for user actors (session cookie, mobile Bearer, personal API
 * key), while the system X-Api-Key keeps working for external tools. Members
 * get 403 (never 401, so the mobile app does not sign them out).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { expectShape } from '../../helpers/assert-spec';
import { ReadarrErrorResponse } from '@/server/openapi/schemas/readarr';
import { insertUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { issueMobileToken } from '@/server/mobile/tokens';
import { generateApiKey } from '@/server/db/api-keys';
import { apiKeySetting } from '@/server/db/settings/api-key';
import { getSeries, insertSeries } from '@/server/db/series';
import { getVolume, insertVolume } from '@/server/db/volumes';
import { POST as authorPost } from '@/app/api/readarr/v1/author/route';
import { DELETE as authorDelete, PUT as authorPut } from '@/app/api/readarr/v1/author/[id]/route';
import { POST as bookPost } from '@/app/api/readarr/v1/book/route';
import { DELETE as bookDelete, PUT as bookPut } from '@/app/api/readarr/v1/book/[id]/route';
import { POST as commandPost } from '@/app/api/readarr/v1/command/route';

const SYSTEM_KEY = 'system-key';

let h: SeedHandle;
let seriesId: number;
let volumeId: number;
let adminCookie: string;
let memberCookie: string;
let memberBearer: string;
let memberPersonalKey: string;

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  await apiKeySetting.set({ key: SYSTEM_KEY, createdAt: '2026-01-01T00:00:00Z' });
  const admin = await insertUser({
    username: 'admin',
    passwordHash: 'x',
    role: 'admin',
    mustChangePassword: false,
  });
  const member = await insertUser({
    username: 'member',
    passwordHash: 'x',
    role: 'user',
    mustChangePassword: false,
  });
  adminCookie = `bookkeeprr_session=${(await createSession({ userId: admin.id, userAgent: null, ipAddress: null })).token}`;
  memberCookie = `bookkeeprr_session=${(await createSession({ userId: member.id, userAgent: null, ipAddress: null })).token}`;
  memberBearer = (await issueMobileToken(member.id)).token;
  memberPersonalKey = (await generateApiKey(member.id, 'scripts')).plaintext;
  seriesId = await insertSeries({
    contentType: 'ebook',
    openlibraryId: 'OLgate',
    status: 'releasing',
    rootPath: '/media/books/G',
    qualityProfileId: h.qpId,
    titleEnglish: 'G',
  });
  volumeId = await insertVolume({ seriesId, number: 1, title: 'Vol 1' });
});
afterEach(() => h.cleanup());

type Auth = Record<string, string>;
const MEMBER_AUTHS: Array<[string, () => Auth]> = [
  ['session cookie', () => ({ cookie: memberCookie })],
  ['mobile Bearer', () => ({ authorization: `Bearer ${memberBearer}` })],
  ['personal API key', () => ({ authorization: `Bearer ${memberPersonalKey}` })],
];

function req(method: string, auth: Auth, body?: unknown, query = ''): Request {
  return new Request(`http://localhost/api/readarr/v1/x${query}`, {
    method,
    headers: { 'content-type': 'application/json', ...auth },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const idCtx = (id: number) => ({ params: Promise.resolve({ id: String(id) }) });

type Case = {
  name: string;
  call: (auth: Auth) => Promise<Response>;
  okStatus: number;
};

const cases: Case[] = [
  {
    name: 'PUT /api/readarr/v1/author/{id}',
    call: (auth) => authorPut(req('PUT', auth, { monitored: false }), idCtx(seriesId)),
    okStatus: 200,
  },
  {
    name: 'DELETE /api/readarr/v1/author/{id}',
    call: (auth) => authorDelete(req('DELETE', auth), idCtx(seriesId)),
    okStatus: 204,
  },
  {
    name: 'PUT /api/readarr/v1/book/{id}',
    call: (auth) => bookPut(req('PUT', auth, { title: 'Renamed' }), idCtx(volumeId)),
    okStatus: 200,
  },
  {
    name: 'DELETE /api/readarr/v1/book/{id}',
    call: (auth) => bookDelete(req('DELETE', auth), idCtx(volumeId)),
    okStatus: 204,
  },
  {
    name: 'POST /api/readarr/v1/command',
    call: (auth) => commandPost(req('POST', auth, { name: 'AuthorSearch', authorId: seriesId })),
    okStatus: 201,
  },
];

/** Adding is open to members, like native POST /api/series. */
const addCases: Case[] = [
  {
    name: 'POST /api/readarr/v1/author',
    call: (auth) =>
      authorPost(
        req('POST', auth, {
          foreignAuthorId: 'OLnew',
          authorName: 'New',
          metadataProfileId: 3,
          qualityProfileId: h.qpId,
          rootFolderPath: '/media/books/New',
        }),
      ),
    okStatus: 201,
  },
  {
    name: 'POST /api/readarr/v1/book',
    call: (auth) =>
      bookPost(
        req('POST', auth, {
          foreignBookId: 'OLbook',
          metadataProfileId: 3,
          qualityProfileId: h.qpId,
          rootFolderPath: '/media/books/Book',
        }),
      ),
    okStatus: 201,
  },
];

describe.each(cases)('$name is admin-only for user actors', ({ name, call, okStatus }) => {
  it.each(MEMBER_AUTHS)('403 for a member via %s, nothing changes', async (_label, auth) => {
    const res = await call(auth());
    expect(res.status).toBe(403);
    await expectShape(ReadarrErrorResponse, res, `${name} 403`);
    expect(await getSeries(seriesId)).not.toBeNull();
    expect((await getSeries(seriesId))?.monitoring).toBe('all');
    expect((await getVolume(volumeId))?.title).toBe('Vol 1');
  });

  it('401 without credentials', async () => {
    const res = await call({});
    expect(res.status).toBe(401);
    await expectShape(ReadarrErrorResponse, res, `${name} 401`);
  });

  it('allowed for an admin session', async () => {
    expect((await call({ cookie: adminCookie })).status).toBe(okStatus);
  });

  it('allowed for the system X-Api-Key', async () => {
    expect((await call({ 'x-api-key': SYSTEM_KEY })).status).toBe(okStatus);
  });
});

describe.each(addCases)('$name is open to every signed-in user', ({ name, call, okStatus }) => {
  it.each(MEMBER_AUTHS)('allowed for a member via %s', async (_label, auth) => {
    expect((await call(auth())).status).toBe(okStatus);
  });

  it('401 without credentials', async () => {
    const res = await call({});
    expect(res.status).toBe(401);
    await expectShape(ReadarrErrorResponse, res, `${name} 401`);
  });

  it('allowed for an admin session', async () => {
    expect((await call({ cookie: adminCookie })).status).toBe(okStatus);
  });

  it('allowed for the system X-Api-Key', async () => {
    expect((await call({ 'x-api-key': SYSTEM_KEY })).status).toBe(okStatus);
  });
});
