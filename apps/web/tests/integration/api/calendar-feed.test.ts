import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { insertUser, updateUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { insertVolume } from '@/server/db/volumes';
import { publicUrlSetting } from '@/server/db/settings/public-url';
import { GET as getFeed, POST as rotateFeed } from '@/app/api/calendar/feed/route';
import { GET as getIcs } from '@/app/api/calendar/feed.ics/route';
import { proxy } from '@/proxy';
import { expectShape } from '../../helpers/assert-spec';
import { CalendarFeedResponse } from '@/server/openapi/schemas/calendar';
import { MessageResponse } from '@/server/openapi/schemas/common';
import { runAsAgent } from '@/server/mcp/agent-context';
import { generateApiKey } from '@/server/db/api-keys';
import { issueMobileToken } from '@/server/mobile/tokens';
import { signOutEverywhere } from '@/server/auth/sign-out-everywhere';
import { hashPassword } from '@/server/auth/password';
import { POST as logoutAll } from '@/app/api/auth/logout/all/route';
import { POST as changePassword } from '@/app/api/auth/change-password/route';

let h: SeedHandle;
let userId: number;
let cookie: string;

beforeEach(async () => {
  h = await seedDb();
  const u = await insertUser({
    username: 'alice',
    passwordHash: 'x',
    role: 'user',
    mustChangePassword: false,
  });
  userId = u.id;
  const s = await createSession({ userId, userAgent: null, ipAddress: null });
  cookie = `bookkeeprr_session=${s.token}`;
});
afterEach(() => h.cleanup());

const feedReq = (method: 'GET' | 'POST', headers: Record<string, string> = { cookie }) =>
  new NextRequest('http://localhost:3000/api/calendar/feed', { method, headers });
const icsReq = (token: string) =>
  new Request(`http://localhost:3000/api/calendar/feed.ics?token=${encodeURIComponent(token)}`);

function inDays(n: number): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + n));
}

describe('GET /api/calendar/feed', () => {
  it('creates the token on first use and returns the same link afterwards', async () => {
    const res = await getFeed(feedReq('GET'));
    expect(res.status).toBe(200);
    const body = await expectShape(CalendarFeedResponse, res, 'GET /api/calendar/feed');
    expect(body.url).toBe(`http://localhost:3000/api/calendar/feed.ics?token=${body.token}`);
    expect(body.webcalUrl).toBe(
      `webcal://localhost:3000/api/calendar/feed.ics?token=${body.token}`,
    );
    const again = await expectShape(
      CalendarFeedResponse,
      await getFeed(feedReq('GET')),
      'GET /api/calendar/feed (again)',
    );
    expect(again.token).toBe(body.token);
  });

  it('uses the configured public URL', async () => {
    await publicUrlSetting.set({ url: 'https://books.example.com/' });
    const body = await expectShape(
      CalendarFeedResponse,
      await getFeed(feedReq('GET')),
      'GET /api/calendar/feed (public url)',
    );
    expect(
      body.webcalUrl.startsWith('webcal://books.example.com/api/calendar/feed.ics?token='),
    ).toBe(true);
  });

  it('401s without a user', async () => {
    const res = await getFeed(feedReq('GET', {}));
    expect(res.status).toBe(401);
    await expectShape(MessageResponse, res, 'GET /api/calendar/feed (401)');
  });

  it('403s for AI agents', async () => {
    const res = await runAsAgent(
      {
        userId,
        role: 'user',
        username: 'alice',
        grantId: 1,
        access: 'full',
        clientName: 'Agent',
        publicOrigin: 'http://localhost:3000',
      },
      () => getFeed(feedReq('GET', {})),
    );
    expect(res.status).toBe(403);
    await expectShape(MessageResponse, res, 'GET /api/calendar/feed (403)');
  });
});

describe('/api/calendar/feed credential gate', () => {
  it('403s a personal API key on GET and POST (no token reveal or rotation)', async () => {
    const key = await generateApiKey(userId, 'scripts');
    const headers = { authorization: `Bearer ${key.plaintext}` };
    for (const call of [getFeed, rotateFeed] as const) {
      const res = await call(feedReq(call === getFeed ? 'GET' : 'POST', headers));
      expect(res.status).toBe(403);
      const body = await expectShape(MessageResponse, res, 'GET|POST /api/calendar/feed (403 key)');
      expect(body.message).toMatch(/API key/);
    }
  });

  it('still serves a mobile Bearer token', async () => {
    const { token } = await issueMobileToken(userId);
    const res = await getFeed(feedReq('GET', { authorization: `Bearer ${token}` }));
    expect(res.status).toBe(200);
    await expectShape(CalendarFeedResponse, res, 'GET /api/calendar/feed (mobile)');
  });
});

describe('calendar feed and signing out everywhere', () => {
  async function userWithPassword(name: string) {
    const u = await insertUser({
      username: name,
      passwordHash: await hashPassword('old-password-1'),
      role: 'user',
      mustChangePassword: false,
    });
    const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
    const c = `bookkeeprr_session=${s.token}`;
    const token = (
      (await (await getFeed(feedReq('GET', { cookie: c }))).json()) as { token: string }
    ).token;
    return { id: u.id, cookie: c, token };
  }

  it('an explicit sign out everywhere (logout/all) replaces the feed link', async () => {
    const u = await userWithPassword('bea');
    const res = await logoutAll(
      new NextRequest('http://localhost:3000/api/auth/logout/all', {
        method: 'POST',
        headers: { cookie: u.cookie },
      }),
    );
    expect(res.status).toBe(200);
    expect((await getIcs(icsReq(u.token))).status).toBe(404);
  });

  it('a voluntary password change keeps the feed link', async () => {
    const u = await userWithPassword('cal');
    const res = await changePassword(
      new NextRequest('http://localhost:3000/api/auth/change-password', {
        method: 'POST',
        headers: { cookie: u.cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ currentPassword: 'old-password-1', newPassword: 'new-password-22' }),
      }),
    );
    expect(res.status).toBe(200);
    expect((await getIcs(icsReq(u.token))).status).toBe(200);
  });

  it('signOutEverywhere rotates the feed only when asked', async () => {
    const u = await userWithPassword('dan');
    await signOutEverywhere(u.id, {}, { rotateCalendarFeed: false });
    expect((await getIcs(icsReq(u.token))).status).toBe(200);
    await signOutEverywhere(u.id, {}, { rotateCalendarFeed: true });
    expect((await getIcs(icsReq(u.token))).status).toBe(404);
  });
});

describe('POST /api/calendar/feed', () => {
  it('replaces the token and the old link stops working', async () => {
    const first = (await (await getFeed(feedReq('GET'))).json()) as { token: string };
    const res = await rotateFeed(feedReq('POST'));
    expect(res.status).toBe(200);
    const next = await expectShape(CalendarFeedResponse, res, 'POST /api/calendar/feed');
    expect(next.token).not.toBe(first.token);
    expect((await getIcs(icsReq(first.token))).status).toBe(404);
    expect((await getIcs(icsReq(next.token))).status).toBe(200);
  });
});

describe('GET /api/calendar/feed.ics', () => {
  it('serves the releases as iCalendar', async () => {
    await insertVolume({ seriesId: h.seriesId, number: 7, releaseDate: inDays(10) });
    await insertVolume({ seriesId: h.seriesId, number: 8, releaseDate: inDays(400) });
    const { token } = (await (await getFeed(feedReq('GET'))).json()) as { token: string };
    const res = await getIcs(icsReq(token));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/calendar; charset=utf-8');
    const ics = await res.text();
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics).toContain('SUMMARY:Test Series Vol. 7');
    expect(ics).not.toContain('Vol. 8');
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);
  });

  it('404s for unknown tokens, a missing token and disabled users', async () => {
    expect((await getIcs(icsReq('nope-not-a-real-token-at-all'))).status).toBe(404);
    expect((await getIcs(new Request('http://localhost:3000/api/calendar/feed.ics'))).status).toBe(
      404,
    );
    const { token } = (await (await getFeed(feedReq('GET'))).json()) as { token: string };
    await updateUser(userId, { disabled: true });
    expect((await getIcs(icsReq(token))).status).toBe(404);
  });

  it('is let through by the proxy without credentials; the link route is not', async () => {
    const pass = await proxy(
      new NextRequest('http://localhost:3000/api/calendar/feed.ics?token=x'),
    );
    expect(pass.headers.get('x-middleware-next')).toBe('1');
    const gated = await proxy(new NextRequest('http://localhost:3000/api/calendar/feed'));
    expect(gated.status).toBe(401);
    const lookalike = await proxy(new NextRequest('http://localhost:3000/api/calendar/feed.icsx'));
    expect(lookalike.status).toBe(401);
  });
});
