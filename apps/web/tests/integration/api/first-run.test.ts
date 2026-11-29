import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { firstRunCompleteSetting } from '@/server/db/settings/first-run';
import { GET as getStatus } from '@/app/api/first-run/status/route';
import { POST as postComplete } from '@/app/api/first-run/complete/route';
import { expectShape } from '../../helpers/assert-spec';
import { FirstRunCompleteResponse, FirstRunStatusResponse } from '@/server/openapi/schemas/system';
import { MessageResponse } from '@/server/openapi/schemas/common';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NextRequest } from 'next/server';
import { POST as postMediaRoot } from '@/app/api/first-run/media-root/route';
import { GET as getCheckPaths } from '@/app/api/first-run/check-paths/route';
import { mediaRootSetting } from '@/server/db/settings/library';
import { issueMobileToken } from '@/server/mobile/tokens';
import { insertUser } from '@/server/db/users';
import { proxy } from '@/proxy';
import { sessionCookie } from '../helpers/sessions';

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb();
});
afterEach(() => h.cleanup());

const completeReq = (): Request =>
  new Request('http://t/api/first-run/complete', { method: 'POST' });

describe('first-run API', () => {
  it('GET /api/first-run/status returns { complete: false } initially', async () => {
    const res = await getStatus();
    expect(res.status).toBe(200);
    await expectShape(FirstRunStatusResponse, res, 'GET /api/first-run/status');
    const body = await res.json();
    expect(body).toEqual({ complete: false });
  });

  it('POST /api/first-run/complete flips the flag', async () => {
    const res = await postComplete(completeReq());
    expect(res.status).toBe(200);
    await expectShape(FirstRunCompleteResponse, res, 'POST /api/first-run/complete');
    const body = await res.json();
    expect(body).toEqual({ ok: true });
    expect(await firstRunCompleteSetting.get()).toBe(true);
  });

  it('POST /api/first-run/complete is idempotent', async () => {
    await postComplete(completeReq());
    const res = await postComplete(completeReq());
    expect(res.status).toBe(200);
    expect(await firstRunCompleteSetting.get()).toBe(true);
  });

  it('GET reflects state after completion', async () => {
    await postComplete(completeReq());
    const res = await getStatus();
    const body = await res.json();
    expect(body).toEqual({ complete: true });
  });
});

describe('first-run write routes once setup has an admin', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'bk-first-run-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const mediaReq = (headers: Record<string, string> = {}): Request =>
    new Request('http://t/api/first-run/media-root', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ path: dir }),
    });
  const checkReq = (headers: Record<string, string> = {}): Request =>
    new Request(`http://t/api/first-run/check-paths?mediaRoot=${encodeURIComponent(dir)}`, {
      headers,
    });
  const completeWith = (headers: Record<string, string> = {}): Request =>
    new Request('http://t/api/first-run/complete', { method: 'POST', headers });

  it('stays open while no account exists (the wizard runs before the admin)', async () => {
    expect((await postMediaRoot(mediaReq())).status).toBe(200);
    expect(await mediaRootSetting.get()).toBe(dir);
    expect((await getCheckPaths(checkReq())).status).toBe(200);
    expect((await postComplete(completeWith())).status).toBe(200);
    const viaProxy = await proxy(new NextRequest('http://t/api/first-run/media-root'));
    expect(viaProxy.headers.get('x-middleware-next')).toBe('1');
  });

  it('refuses anonymous callers and members once an account exists', async () => {
    const member = await sessionCookie('user', 'member');
    await sessionCookie('admin');
    const variants: Array<Record<string, string>> = [{}, { cookie: member }];
    for (const headers of variants) {
      const want = 'cookie' in headers ? 403 : 401;
      const m = await postMediaRoot(mediaReq(headers));
      expect(m.status).toBe(want);
      await expectShape(MessageResponse, m, 'POST /api/first-run/media-root');
      expect((await getCheckPaths(checkReq(headers))).status).toBe(want);
      const c = await postComplete(completeWith(headers));
      expect(c.status).toBe(want);
      await expectShape(MessageResponse, c, 'POST /api/first-run/complete');
    }
    expect(await mediaRootSetting.get()).not.toBe(dir);
    expect(await firstRunCompleteSetting.get()).toBe(false);
  });

  it('the proxy no longer exempts the write routes, only status', async () => {
    await sessionCookie('admin');
    for (const path of [
      '/api/first-run/media-root',
      '/api/first-run/complete',
      '/api/first-run/check-paths',
    ]) {
      const r = await proxy(new NextRequest(`http://t${path}`, { method: 'POST' }));
      expect(r.status, path).toBe(401);
    }
    const status = await proxy(new NextRequest('http://t/api/first-run/status'));
    expect(status.headers.get('x-middleware-next')).toBe('1');
  });

  it('lets the admin who just registered finish the wizard (web cookie and mobile Bearer)', async () => {
    const admin = await sessionCookie('admin');
    expect((await postMediaRoot(mediaReq({ cookie: admin }))).status).toBe(200);
    expect(await mediaRootSetting.get()).toBe(dir);
    expect((await getCheckPaths(checkReq({ cookie: admin }))).status).toBe(200);
    const phone = await insertUser({
      username: 'phone-admin',
      passwordHash: 'x',
      role: 'admin',
      mustChangePassword: false,
    });
    const bearer = { authorization: `Bearer ${(await issueMobileToken(phone.id)).token}` };
    expect((await postMediaRoot(mediaReq(bearer))).status).toBe(200);
    const done = await postComplete(completeWith(bearer));
    expect(done.status).toBe(200);
    await expectShape(FirstRunCompleteResponse, done, 'POST /api/first-run/complete');
    expect(await firstRunCompleteSetting.get()).toBe(true);
  });
});
