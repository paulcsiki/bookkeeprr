import { getDb } from '@/server/db/client';
import { mobileTokens } from '@/server/db/schema';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cloudSettings } from '@/server/db/settings/cloud';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { insertUser, updateUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { generateApiKey } from '@/server/db/api-keys';
import { issueMobileToken, validateBearerToken } from '@/server/mobile/tokens';
import { POST as refresh } from '@/app/api/mobile/auth/refresh/route';
import { POST as logout } from '@/app/api/mobile/auth/logout/route';
import { upsertPushDevice, listPushDeviceTokensForUsers } from '@/server/db/mobile-push-devices';
import { GET as listDevices } from '@/app/api/auth/devices/route';
import { DELETE as revokeDevice } from '@/app/api/auth/devices/[id]/route';
import { expectShape } from '../../helpers/assert-spec';
import { MobileDevicesListResponse } from '@/server/openapi/schemas/auth';
import { MessageResponse } from '@/server/openapi/schemas/common';

let h: SeedHandle;
let userId: number;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  userId = (
    await insertUser({
      username: 'ivy@example.com',
      passwordHash: 'h',
      role: 'user',
      mustChangePassword: false,
    })
  ).id;
});
afterEach(() => h.cleanup());

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request('http://localhost/api/mobile/auth/refresh', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

describe('POST /api/mobile/auth/refresh', () => {
  it('rotates the pair: new token works, old token and refresh token stop', async () => {
    const old = await issueMobileToken(userId, { label: 'Pixel' });
    const res = await refresh(post({ refreshToken: old.refreshToken }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { token: string; refreshToken: string; expiresAt: string };
    expect(await validateBearerToken(body.token)).toBe(userId);
    expect(await validateBearerToken(old.token)).toBeNull();
    expect(new Date(body.expiresAt).getTime()).toBeGreaterThan(Date.now() + 89 * 86_400_000);
    // A replay inside the grace window (lost response) is answered with a fresh pair.
    const replay = await refresh(post({ refreshToken: old.refreshToken }));
    expect(replay.status).toBe(200);
    // A replay long after is reuse and is refused.
    await getDb()
      .update(mobileTokens)
      .set({ rotatedAt: new Date(Date.now() - 5 * 60_000) });
    const reuse = await refresh(post({ refreshToken: old.refreshToken }));
    expect(reuse.status).toBe(401);
  });

  it('refuses a disabled account', async () => {
    const old = await issueMobileToken(userId);
    await updateUser(userId, { disabled: true });
    const res = await refresh(post({ refreshToken: old.refreshToken }));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'invalid_refresh_token' });
  });
});

describe('POST /api/mobile/auth/logout', () => {
  it('deletes only the calling token', async () => {
    const mine = await issueMobileToken(userId);
    const other = await issueMobileToken(userId);
    const res = await logout(
      new Request('http://localhost/api/mobile/auth/logout', {
        method: 'POST',
        headers: { authorization: `Bearer ${mine.token}` },
      }),
    );
    expect(res.status).toBe(200);
    expect(await validateBearerToken(mine.token)).toBeNull();
    expect(await validateBearerToken(other.token)).toBe(userId);
  });

  it("with a device_token, also removes that install's push registration", async () => {
    const mine = await issueMobileToken(userId);
    await upsertPushDevice({
      userId,
      deviceToken: 'fcm-a',
      platform: 'android',
      snsEndpointArn: null,
    });
    await upsertPushDevice({ userId, deviceToken: 'fcm-b', platform: 'ios', snsEndpointArn: null });
    const res = await logout(
      new Request('http://localhost/api/mobile/auth/logout', {
        method: 'POST',
        headers: { authorization: `Bearer ${mine.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ device_token: 'fcm-a' }),
      }),
    );
    expect(res.status).toBe(200);
    expect(await validateBearerToken(mine.token)).toBeNull();
    expect(await listPushDeviceTokensForUsers([userId])).toEqual([
      { userId, deviceToken: 'fcm-b' },
    ]);
  });
});

describe('POST /api/mobile/auth/logout with a hung cloud relay', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('revokes the token and drops the push row even when the relay never answers', async () => {
    const mine = await issueMobileToken(userId);
    await upsertPushDevice({
      userId,
      deviceToken: 'fcm-a',
      platform: 'android',
      snsEndpointArn: null,
    });
    await cloudSettings.set({
      enabled: true,
      tenantId: 'tnt-1',
      accessToken: 'cached',
      accessTokenExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    });
    const fetchSpy = vi.fn(() => new Promise<Response>(() => {}));
    vi.stubGlobal('fetch', fetchSpy);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

    const pending = logout(
      new Request('http://localhost/api/mobile/auth/logout', {
        method: 'POST',
        headers: { authorization: `Bearer ${mine.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ device_token: 'fcm-a' }),
      }),
    );
    await vi.advanceTimersByTimeAsync(5_000);
    const res = await pending;
    expect(res.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalled();
    expect(await validateBearerToken(mine.token)).toBeNull();
    expect(await listPushDeviceTokensForUsers([userId])).toEqual([]);
  });
});

describe('POST /api/mobile/auth/logout from an account the phone has left', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('leaves the cloud registration alone when another account now holds the token', async () => {
    const other = await insertUser({
      username: 'next@example.com',
      passwordHash: 'h',
      role: 'user',
      mustChangePassword: false,
    });
    const old = await issueMobileToken(userId);
    await upsertPushDevice({ userId, deviceToken: 'fcm-x', platform: 'ios', snsEndpointArn: null });
    // The phone signed in to another account, which re-registered the token.
    await upsertPushDevice({
      userId: other.id,
      deviceToken: 'fcm-x',
      platform: 'ios',
      snsEndpointArn: null,
    });
    await cloudSettings.set({
      enabled: true,
      tenantId: 'tnt-1',
      accessToken: 'cached',
      accessTokenExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    });
    const fetchSpy = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchSpy);

    // A queued sign-out from the old account arrives late.
    const res = await logout(
      new Request('http://localhost/api/mobile/auth/logout', {
        method: 'POST',
        headers: { authorization: `Bearer ${old.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ device_token: 'fcm-x' }),
      }),
    );
    expect(res.status).toBe(200);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await listPushDeviceTokensForUsers([other.id])).toEqual([
      { userId: other.id, deviceToken: 'fcm-x' },
    ]);
  });
});

describe('/api/auth/devices', () => {
  it('lists paired phones and revokes one from the web', async () => {
    const phone = await issueMobileToken(userId, { label: 'Pixel' });
    const tablet = await issueMobileToken(userId, { label: 'iPad' });
    const s = await createSession({ userId, userAgent: null, ipAddress: null });
    const cookie = { cookie: `bookkeeprr_session=${s.token}` };

    const list = await listDevices(
      new Request('http://localhost/api/auth/devices', { headers: cookie }),
    );
    const body = await expectShape(MobileDevicesListResponse, list, 'GET /api/auth/devices');
    expect(body.devices.map((d) => d.label).sort()).toEqual(['Pixel', 'iPad']);
    const pixel = body.devices.find((d) => d.label === 'Pixel')!;

    const del = await revokeDevice(
      new Request(`http://localhost/api/auth/devices/${pixel.id}`, {
        method: 'DELETE',
        headers: cookie,
      }),
      { params: Promise.resolve({ id: String(pixel.id) }) },
    );
    expect(del.status).toBe(200);
    expect(await validateBearerToken(phone.token)).toBeNull();
    expect(await validateBearerToken(tablet.token)).toBe(userId);

    const again = await revokeDevice(
      new Request(`http://localhost/api/auth/devices/${pixel.id}`, {
        method: 'DELETE',
        headers: cookie,
      }),
      { params: Promise.resolve({ id: String(pixel.id) }) },
    );
    expect(again.status).toBe(404);
    await expectShape(MessageResponse, again, 'DELETE /api/auth/devices/{id} (404)');
  });

  it('marks the current phone for a Bearer caller and refuses a personal API key on delete', async () => {
    const phone = await issueMobileToken(userId, { label: 'Pixel' });
    const list = await listDevices(
      new Request('http://localhost/api/auth/devices', {
        headers: { authorization: `Bearer ${phone.token}` },
      }),
    );
    const body = (await list.json()) as { devices: { id: number; current: boolean }[] };
    expect(body.devices[0]!.current).toBe(true);

    const key = await generateApiKey(userId, 'script');
    const del = await revokeDevice(
      new Request(`http://localhost/api/auth/devices/${body.devices[0]!.id}`, {
        method: 'DELETE',
        headers: { authorization: `Bearer ${key.plaintext}` },
      }),
      { params: Promise.resolve({ id: String(body.devices[0]!.id) }) },
    );
    expect(del.status).toBe(403);
  });
});
