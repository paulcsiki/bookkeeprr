import {
  FirstRunPaths,
  HandshakeResponse,
  NativeLoginResponse,
  NativeTokenResponse,
  OidcInfoResponse,
  SuwayomiSettings,
  SuwayomiTestResult,
} from '@/api/schemas';
import {
  isPlausibleServerUrl,
  needsFirstAdmin,
  normalizeServerUrl,
  probeServer,
  chooseNewPassword,
  registerFirstAdmin,
  signInWithPassword,
  verifyTwoFactor,
  NativeAuthError,
} from '@/auth/native-sign-in';
import { deviceLabel } from '@/auth/device-label';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import {
  changePasswordReply,
  checkPathsReply,
  handshakeReply,
  loginReply,
  oidcInfoReply,
  registerFirstAdminReply,
  suwayomiSettingsFixture,
  suwayomiTestFixture,
  totpReply,
} from '../../mocks/onboarding-fixtures';

// The mock contract must parse with the app's schemas, which mirror the
// server's (apps/web/src/server/openapi/schemas/auth.ts MobileTokenResponse,
// LoginTotpChallengeResponse, MobileMustChangeResponse; the handshake route).
describe('onboarding mock fixtures match the app schemas', () => {
  it('handshakes', () => {
    for (const host of ['srv', 'srv-both', 'srv-sso', 'srv-proxy', 'srv-new']) {
      const r = handshakeReply(`https://${host}`);
      if (r === 'tls') throw new Error('unexpected');
      expect(HandshakeResponse.safeParse(r.body).success).toBe(true);
    }
    expect(handshakeReply('https://srv-tls')).toBe('tls');
  });

  it('sign-in replies', () => {
    for (const r of [
      loginReply('https://srv', { username: 'a@b.c', password: 'x' }),
      loginReply('https://srv', { username: 'totp@b.c', password: 'x' }),
      loginReply('https://srv', { username: 'temp@b.c', password: 'x' }),
      totpReply({ challengeToken: 'chal-1', code: '123456' }),
      totpReply({ challengeToken: 'chal-temp', code: '123456' }),
    ]) {
      expect(r.status).toBe(200);
      expect(NativeLoginResponse.safeParse(r.body).success).toBe(true);
    }
    expect(
      NativeTokenResponse.safeParse(changePasswordReply({ newPassword: 'long-enough' }).body)
        .success,
    ).toBe(true);
    expect(
      NativeTokenResponse.safeParse(registerFirstAdminReply('https://srv-new').body).success,
    ).toBe(true);
  });

  it('setup replies', () => {
    expect(OidcInfoResponse.safeParse(oidcInfoReply('https://srv-sso').body).success).toBe(true);
    expect(FirstRunPaths.safeParse(checkPathsReply('/x').body).success).toBe(true);
    expect(SuwayomiSettings.safeParse(suwayomiSettingsFixture).success).toBe(true);
    expect(SuwayomiTestResult.safeParse(suwayomiTestFixture).success).toBe(true);
  });
});

describe('server address helpers', () => {
  it('normalizes what the user typed', () => {
    expect(normalizeServerUrl('  ')).toBe('');
    expect(normalizeServerUrl('books.lan:8787/')).toBe('https://books.lan:8787');
    expect(normalizeServerUrl('http://192.168.1.20:8787')).toBe('http://192.168.1.20:8787');
    expect(normalizeServerUrl('HTTPS://Srv//')).toBe('HTTPS://Srv');
  });

  it('accepts only plausible URLs', () => {
    expect(isPlausibleServerUrl('https://srv')).toBe(true);
    expect(isPlausibleServerUrl('https://')).toBe(false);
    expect(isPlausibleServerUrl('https://a b')).toBe(false);
  });

  it('offers first-admin setup only when no admin exists', () => {
    const base = HandshakeResponse.parse({
      server_version: '1',
      supported_auth_modes: ['password'],
      brand: 'bookkeeprr',
    });
    expect(needsFirstAdmin(base)).toBe(false);
    expect(needsFirstAdmin({ ...base, setup_required: true, admin_exists: false })).toBe(true);
    // Users exist but the wizard was never finished: sign in.
    expect(needsFirstAdmin({ ...base, setup_required: true, admin_exists: true })).toBe(false);
    // Older server without admin_exists: trust setup_required.
    expect(needsFirstAdmin({ ...base, setup_required: true })).toBe(true);
  });
});

describe('probeServer (MSW)', () => {
  it('classifies a bookkeeprr server, a non-bookkeeprr answer and a TLS failure', async () => {
    expect((await probeServer('https://srv')).ok).toBe(true);
    const notBk = await probeServer('https://srv-notbk');
    expect(notBk.ok === false && notBk.kind).toBe('not_bookkeeprr');
    const spy = jest
      .spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(new Error('SSL handshake: self signed certificate'));
    const tls = await probeServer('https://selfsigned.lan');
    expect(tls.ok === false && tls.kind).toBe('tls');
    spy.mockRestore();
  });
});

describe('signInWithPassword (MSW)', () => {
  it('maps the three 200 shapes and the error statuses', async () => {
    const done = await signInWithPassword('https://srv/', ' a@b.c ', 'pw', null);
    expect(done).toEqual({
      kind: 'done',
      creds: expect.objectContaining({ serverUrl: 'https://srv', token: 'tok-test' }),
    });
    expect((await signInWithPassword('https://srv', 'totp@b.c', 'pw', null)).kind).toBe('totp');
    expect((await signInWithPassword('https://srv', 'temp@b.c', 'pw', null)).kind).toBe(
      'change_password',
    );
    await expect(signInWithPassword('https://srv', 'a@b.c', 'wrong', null)).rejects.toMatchObject({
      kind: 'invalid',
    });
    const ssoOnly = await signInWithPassword('https://srv-sso', 'a@b.c', 'pw', null).catch(
      (e: unknown) => e,
    );
    expect(ssoOnly).toBeInstanceOf(NativeAuthError);
    expect((ssoOnly as NativeAuthError).kind).toBe('sso_only');
  });
});

describe('rate limiting (MSW)', () => {
  it('maps a 429 to a friendly "try again in" error using Retry-After', async () => {
    const e = await signInWithPassword('https://srv', 'a@b.c', 'limited', null).catch(
      (err: unknown) => err,
    );
    expect(e).toBeInstanceOf(NativeAuthError);
    expect((e as NativeAuthError).kind).toBe('rate_limited');
    expect((e as NativeAuthError).status).toBe(429);
    expect((e as NativeAuthError).retryAfterSeconds).toBe(120);
    expect((e as NativeAuthError).message).toBe('Too many attempts. Try again in 2 minutes.');
  });

  it('a 429 on the two-factor step reads the same way', async () => {
    const e = await verifyTwoFactor('https://srv', 'chal-1', '999999', null).catch(
      (err: unknown) => err,
    );
    expect((e as NativeAuthError).kind).toBe('rate_limited');
    expect((e as NativeAuthError).message).toBe('Too many attempts. Try again in 30 seconds.');
  });
});

describe('signInWithPassword: disabled account (MSW)', () => {
  it('a 401 "Account disabled" says the account is disabled, not wrong credentials', async () => {
    const e = await signInWithPassword('https://srv', 'disabled-user', 'right', null).catch(
      (err: unknown) => err,
    );
    expect((e as NativeAuthError).kind).toBe('disabled');
    expect((e as NativeAuthError).message).toBe(
      'This account is disabled. Ask an admin to turn it back on.',
    );
  });

  it('other 401s still read as wrong credentials', async () => {
    const e = await signInWithPassword('https://srv', 'someone', 'wrong', null).catch(
      (err: unknown) => err,
    );
    expect((e as NativeAuthError).kind).toBe('invalid');
    expect((e as NativeAuthError).message).toBe('Wrong email or password.');
  });
});

describe('verifyTwoFactor errors (MSW)', () => {
  it('a used-up challenge asks to sign in again', async () => {
    const e = await verifyTwoFactor('https://srv', 'chal-1', '222222', null).catch(
      (err: unknown) => err,
    );
    expect((e as NativeAuthError).kind).toBe('invalid');
    expect((e as NativeAuthError).message).toBe('Too many wrong codes. Go back and sign in again.');
  });

  it('a code that was just used says to wait for the next one, not that it did not match', async () => {
    const e = await verifyTwoFactor('https://srv', 'chal-1', '333333', null).catch(
      (err: unknown) => err,
    );
    expect((e as NativeAuthError).kind).toBe('invalid');
    expect((e as NativeAuthError).message).toBe(
      'This code was just used. Wait for the next code and try again.',
    );
  });

  it('"Invalid state." (account disabled mid-sign-in) gets a friendly message', async () => {
    const e = await verifyTwoFactor('https://srv', 'chal-1', '111111', null).catch(
      (err: unknown) => err,
    );
    expect((e as NativeAuthError).message).toBe(
      "This sign-in can't be finished. The account may have been disabled. Go back and try again, or ask an admin.",
    );
  });
});

// MP-14: every route that mints a token gets this device's name, so the token
// is labelled in Account > Devices > Paired phones.
describe('device_name on token-minting bodies', () => {
  const tokens = {
    token: 'tok-test',
    refreshToken: 'ref-test',
    expiresAt: '2999-01-01T00:00:00Z',
    user: { id: 1, username: 'a@b.c', role: 'admin' },
  };
  it.each([
    ['/api/mobile/auth/login', () => signInWithPassword('https://srv', 'a@b.c', 'pw', null)],
    ['/api/mobile/auth/login/totp', () => verifyTwoFactor('https://srv', 'ch', '123456', null)],
    [
      '/api/mobile/auth/change-password',
      () => chooseNewPassword('https://srv', 'ct', 'new-password-1', null),
    ],
    [
      '/api/mobile/auth/register-first-admin',
      () => registerFirstAdmin('https://srv', 'a@b.c', 'pw-long-1', null),
    ],
  ])('%s sends device_name', async (path, call) => {
    let body: Record<string, unknown> | null = null;
    server.use(
      http.post(`https://srv${path}`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(tokens);
      }),
    );
    await call().catch(() => undefined);
    expect(body).not.toBeNull();
    expect(body!.device_name).toBe(deviceLabel());
    expect(typeof body!.device_name).toBe('string');
  });
});
