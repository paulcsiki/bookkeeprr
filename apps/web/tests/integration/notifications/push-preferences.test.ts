import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { insertUser } from '@/server/db/users';
import { cloudSettings } from '@/server/db/settings/cloud';
import { notificationsSetting } from '@/server/db/settings/notifications';
import { upsertPushDevice } from '@/server/db/mobile-push-devices';
import { updateNotificationPrefs } from '@/server/db/notification-prefs';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { getDb } from '@/server/db/client';
import { getOrCreateNotificationPrefs } from '@/server/db/notification-prefs';
import { notify } from '@/server/notifications';

type FetchArgs = Parameters<typeof fetch>;

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
});
afterEach(() => {
  vi.unstubAllGlobals();
  h.cleanup();
});

const FAILURE = {
  kind: 'failure' as const,
  stage: 'grab' as const,
  series: null,
  release: null,
  error: { code: 'x', message: 'x' },
};

describe("push notifications follow each user's own toggles", () => {
  it('pushes even when the webhook event toggle is off, skipping users who turned it off', async () => {
    const defaults = await notificationsSetting.get();
    await notificationsSetting.set({ ...defaults, eventFailure: false });
    const ann = await insertUser({
      username: 'ann@example.com',
      passwordHash: 'h',
      role: 'user',
      mustChangePassword: false,
    });
    const bo = await insertUser({
      username: 'bo@example.com',
      passwordHash: 'h',
      role: 'user',
      mustChangePassword: false,
    });
    await upsertPushDevice({
      userId: ann.id,
      deviceToken: 'tok-ann',
      platform: 'ios',
      snsEndpointArn: 'arn:a',
    });
    await upsertPushDevice({
      userId: bo.id,
      deviceToken: 'tok-bo',
      platform: 'ios',
      snsEndpointArn: 'arn:b',
    });
    await updateNotificationPrefs(bo.id, { pushFailure: false });
    await cloudSettings.set({
      enabled: true,
      tenantId: 'tnt-1',
      accessToken: 'cached',
      accessTokenExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    });
    const fetchSpy = vi.fn<(...args: FetchArgs) => Promise<Response>>(
      async () =>
        new Response(JSON.stringify({ results: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    );
    vi.stubGlobal('fetch', fetchSpy);

    await notify(FAILURE);

    expect(fetchSpy).toHaveBeenCalledOnce();
    const body = JSON.parse((fetchSpy.mock.calls[0]![1] as RequestInit).body as string);
    expect(body.device_tokens).toEqual(['tok-ann']);
  });
});

describe('update-available pushes', () => {
  it('go to admins only (members cannot act on a server update)', async () => {
    const admin = await insertUser({
      username: 'root@example.com',
      passwordHash: 'h',
      role: 'admin',
      mustChangePassword: false,
    });
    const member = await insertUser({
      username: 'mem@example.com',
      passwordHash: 'h',
      role: 'user',
      mustChangePassword: false,
    });
    for (const [u, t] of [
      [admin, 'tok-admin'],
      [member, 'tok-member'],
    ] as const) {
      await upsertPushDevice({
        userId: u.id,
        deviceToken: t,
        platform: 'ios',
        snsEndpointArn: `arn:${t}`,
      });
    }
    await cloudSettings.set({
      enabled: true,
      tenantId: 'tnt-1',
      accessToken: 'cached',
      accessTokenExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    });
    const fetchSpy = vi.fn<(...args: FetchArgs) => Promise<Response>>(
      async () =>
        new Response(JSON.stringify({ results: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    );
    vi.stubGlobal('fetch', fetchSpy);
    await notify({
      kind: 'update-available',
      currentVersion: '1.0.0',
      latestVersion: '1.1.0',
      releaseUrl: 'https://x',
    });
    const body = JSON.parse((fetchSpy.mock.calls[0]![1] as RequestInit).body as string);
    expect(body.device_tokens).toEqual(['tok-admin']);
  });
});

describe('migration that carries server-wide push toggles over to users', () => {
  it('turns off the matching per-user toggle for every user', async () => {
    const u = await insertUser({
      username: 'a@example.com',
      passwordHash: 'h',
      role: 'user',
      mustChangePassword: false,
    });
    const defaults = await notificationsSetting.get();
    await notificationsSetting.set({ ...defaults, pushFailure: false });
    const text = readFileSync(
      join(process.cwd(), 'drizzle/0061_seed_user_push_from_server.sql'),
      'utf8',
    );
    for (const stmt of text.split('--> statement-breakpoint')) {
      const clean = stmt
        .split('\n')
        .filter((l) => !l.startsWith('--'))
        .join('\n')
        .trim();
      if (clean) getDb().run(sql.raw(clean));
    }
    const prefs = await getOrCreateNotificationPrefs(u.id);
    expect(prefs.pushFailure).toBe(false);
    expect(prefs.pushGrabSuccess).toBe(true);
  });
});
