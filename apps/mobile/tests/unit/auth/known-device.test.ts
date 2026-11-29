// Known-device token: returned by the native sign-in routes after a complete
// sign-in, kept in secure storage per server, sent back on later sign-ins in
// X-Bookkeeprr-Device, never sent to another server, kept on sign-out.

import { http, HttpResponse } from 'msw';
import * as SecureStore from '@/lib/secure-storage';
import { knownDeviceStore, KNOWN_DEVICE_KEY } from '@/auth/known-device-store';
import { tokenStore } from '@/auth/token-store';
import {
  chooseNewPassword,
  registerFirstAdmin,
  signInWithPassword,
  verifyTwoFactor,
} from '@/auth/native-sign-in';
import { server } from '../../mocks/server';

const TOKENS = { token: 'tok', refreshToken: 'ref', expiresAt: '2026-08-25T00:00:00Z' };

// An in-memory stand-in for the Keychain behind the global secure-storage mock.
let vault: Record<string, string> = {};
beforeEach(() => {
  vault = {};
  (SecureStore.getItemAsync as jest.Mock).mockImplementation(async (k: string) => vault[k] ?? null);
  (SecureStore.setItemAsync as jest.Mock).mockImplementation(async (k: string, v: string) => {
    vault[k] = v;
  });
  (SecureStore.deleteItemAsync as jest.Mock).mockImplementation(async (k: string) => {
    delete vault[k];
  });
});
afterEach(() => {
  (SecureStore.getItemAsync as jest.Mock).mockReset().mockResolvedValue(null);
  (SecureStore.setItemAsync as jest.Mock).mockReset().mockResolvedValue(undefined);
  (SecureStore.deleteItemAsync as jest.Mock).mockReset().mockResolvedValue(undefined);
});

/** Answer a route and record the X-Bookkeeprr-Device header it got. */
function capture(url: string, body: Record<string, unknown>): { seen: Array<string | null> } {
  const seen: Array<string | null> = [];
  server.use(
    http.post(url, ({ request }) => {
      seen.push(request.headers.get('x-bookkeeprr-device'));
      return HttpResponse.json(body);
    }),
  );
  return { seen };
}

describe('known-device token', () => {
  it('is stored after a sign-in and sent back on the next one (password + 2FA steps)', async () => {
    const first = capture('https://srv/api/mobile/auth/login', {
      ...TOKENS,
      knownDeviceToken: 'kd-1',
    });
    await signInWithPassword('https://srv/', 'a@b.c', 'pw', null);
    expect(first.seen).toEqual([null]);
    expect(await knownDeviceStore.get('https://srv')).toBe('kd-1');

    const second = capture('https://srv/api/mobile/auth/login', {
      requiresTotp: true,
      challengeToken: 'chal',
    });
    await signInWithPassword('https://srv', 'a@b.c', 'pw', null);
    expect(second.seen).toEqual(['kd-1']);

    const totp = capture('https://srv/api/mobile/auth/login/totp', {
      ...TOKENS,
      knownDeviceToken: 'kd-2',
    });
    const step = await verifyTwoFactor('https://srv', 'chal', '123456', null);
    expect(step.kind).toBe('done');
    expect(totp.seen).toEqual(['kd-1']);
    // A fresh token replaces the old one.
    expect(await knownDeviceStore.get('https://srv')).toBe('kd-2');
  });

  it('the forced password change stores the fresh token it returns', async () => {
    capture('https://srv/api/mobile/auth/change-password', { ...TOKENS, knownDeviceToken: 'kd-3' });
    await chooseNewPassword('https://srv', 'chg', 'long-enough-1', null);
    expect(await knownDeviceStore.get('https://srv')).toBe('kd-3');
  });

  it('first-admin registration stores the token it returns', async () => {
    server.use(
      http.post('https://srv/api/mobile/auth/register-first-admin', () =>
        HttpResponse.json({ ...TOKENS, knownDeviceToken: 'kd-first' }, { status: 201 }),
      ),
    );
    await registerFirstAdmin('https://srv/', 'owner@example.com', 'long-enough-1', null);
    expect(await knownDeviceStore.get('https://srv')).toBe('kd-first');
  });

  it('is never sent to another server, and a new server replaces it', async () => {
    await knownDeviceStore.save('https://srv', 'kd-srv');
    const other = capture('https://other/api/mobile/auth/login', {
      ...TOKENS,
      knownDeviceToken: 'kd-other',
    });
    await signInWithPassword('https://other', 'a@b.c', 'pw', null);
    expect(other.seen).toEqual([null]);
    expect(await knownDeviceStore.get('https://srv')).toBeNull();
    expect(await knownDeviceStore.get('https://other')).toBe('kd-other');
  });

  it('an older server that returns none leaves the stored token alone', async () => {
    await knownDeviceStore.save('https://srv', 'kd-keep');
    capture('https://srv/api/mobile/auth/login', TOKENS);
    await signInWithPassword('https://srv', 'a@b.c', 'pw', null);
    expect(await knownDeviceStore.get('https://srv')).toBe('kd-keep');
  });

  it('survives sign-out (the credentials are cleared, not the device token)', async () => {
    await knownDeviceStore.save('https://srv', 'kd-keep');
    await tokenStore.clear();
    expect(vault[KNOWN_DEVICE_KEY]).toBeDefined();
    expect(await knownDeviceStore.get('https://srv/')).toBe('kd-keep');
  });

  it('ignores a corrupt stored value', async () => {
    vault[KNOWN_DEVICE_KEY] = '{not json';
    expect(await knownDeviceStore.get('https://srv')).toBeNull();
  });
});
