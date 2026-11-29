// Onboarding / sign-in mock contract, shared by the Jest MSW handlers
// (tests/mocks/handlers.ts) and the in-app Maestro fetch mock
// (src/lib/e2e-fetch-mock.ts). Pure: no msw, no fetch. Shapes mirror the
// server (apps/web/src/app/api/mobile/*, schemas/auth.ts) and are parsed with
// the app's zod schemas in tests/unit/auth/onboarding-fixtures.test.ts.
//
// Server variants are picked by host so Maestro flows need no extra build
// flags (all of these start with https://srv, which the e2e mock owns):
//   https://srv         password sign-in, set up
//   https://srv-both    password + single sign-on
//   https://srv-sso     single sign-on only (password off)
//   https://srv-proxy   password + reverse-proxy sign-in
//   https://srv-new     not set up, no admin yet
//   https://srv-notbk   answers, but not bookkeeprr
//   https://srv-tls     self-signed certificate (handshake rejects)
// Credentials: password `wrong` fails; an email containing `totp` gets the
// two-factor step (code 000000 fails, 999999 is rate limited, 222222 used up
// the challenge, 111111 hits a user disabled mid-flow); password `limited` is
// rate limited (429); one containing `temp` must choose a
// new password.

export type MockReply = { status: number; body: unknown; headers?: Record<string, string> };

/** The server's sign-in rate-limit reply (429 + Retry-After). */
function rateLimited(retryAfterSeconds: number, message: string): MockReply {
  return {
    status: 429,
    body: { message },
    headers: { 'Retry-After': String(retryAfterSeconds) },
  };
}

const TOKENS = {
  token: 'tok-test',
  refreshToken: 'ref-test',
  expiresAt: '2026-08-25T00:00:00Z',
};

export function hostVariant(url: string): string {
  const m = /^https?:\/\/([^/:?#]+)/i.exec(url);
  return (m?.[1] ?? '').toLowerCase();
}

/** GET /api/mobile/handshake. `null` = not JSON (an unrelated web server). */
export function handshakeReply(url: string): MockReply | 'tls' {
  const host = hostVariant(url);
  if (host === 'srv-tls') return 'tls';
  if (host === 'srv-notbk') return { status: 200, body: null };
  const modes =
    host === 'srv-sso'
      ? ['oidc']
      : host === 'srv-both'
        ? ['password', 'oidc']
        : host === 'srv-proxy'
          ? ['password', 'forward_auth']
          : ['password'];
  const fresh = host === 'srv-new';
  return {
    status: 200,
    body: {
      server_version: '0.1.0',
      supported_auth_modes: modes,
      brand: 'bookkeeprr',
      push_enabled: false,
      setup_required: fresh,
      admin_exists: !fresh,
    },
  };
}

export function oidcInfoReply(url: string): MockReply {
  const host = hostVariant(url);
  const enabled = host === 'srv-sso' || host === 'srv-both';
  return {
    status: 200,
    body: { enabled, buttonLabel: 'Sign in with Authentik', localDisabled: host === 'srv-sso' },
  };
}

/** POST /api/mobile/auth/login. */
export function loginReply(url: string, body: { username?: string; password?: string }): MockReply {
  if (hostVariant(url) === 'srv-sso') {
    return {
      status: 403,
      body: { message: 'Password sign-in is turned off on this server. Use single sign-on.' },
    };
  }
  const user = (body.username ?? '').toLowerCase();
  if (body.password === 'limited') {
    return rateLimited(120, 'Too many attempts. Try again in 2 minutes.');
  }
  if (!user || body.password === 'wrong' || !body.password) {
    return { status: 401, body: { message: 'Invalid username or password' } };
  }
  if (user.includes('disabled')) {
    // The server says so only after the correct password.
    return { status: 401, body: { message: 'Account disabled' } };
  }
  if (user.includes('totp')) {
    return {
      status: 200,
      body: { requiresTotp: true, challengeToken: user.includes('temp') ? 'chal-temp' : 'chal-1' },
    };
  }
  if (user.includes('temp')) {
    return { status: 200, body: { mustChangePassword: true, changeToken: 'chg-1' } };
  }
  return { status: 200, body: TOKENS };
}

/** POST /api/mobile/auth/login/totp. */
export function totpReply(body: { challengeToken?: string; code?: string }): MockReply {
  if (body.code === '000000') {
    return { status: 401, body: { message: 'Invalid code. Please try again.' } };
  }
  if (body.code === '999999') return rateLimited(30, 'Too many attempts. Try again in 30 seconds.');
  // The code was just used (say, on the web a moment ago).
  if (body.code === '333333') {
    return {
      status: 401,
      body: { message: 'This code was just used. Wait for the next code and try again.' },
    };
  }
  if (body.code === '222222') {
    return { status: 401, body: { message: 'Too many wrong codes. Please sign in again.' } };
  }
  // The account was disabled between the password and the code.
  if (body.code === '111111') return { status: 400, body: { message: 'Invalid state.' } };
  if (body.challengeToken === 'chal-temp') {
    return { status: 200, body: { mustChangePassword: true, changeToken: 'chg-1' } };
  }
  return { status: 200, body: TOKENS };
}

/** POST /api/mobile/auth/change-password. */
export function changePasswordReply(body: { newPassword?: string }): MockReply {
  if ((body.newPassword ?? '').length < 8) {
    return { status: 400, body: { message: 'password must be at least 8 characters' } };
  }
  return { status: 200, body: TOKENS };
}

/** POST /api/mobile/auth/register-first-admin. */
export function registerFirstAdminReply(url: string): MockReply {
  if (hostVariant(url) !== 'srv-new') {
    return { status: 409, body: { message: 'First admin already registered' } };
  }
  return { status: 201, body: TOKENS };
}

/** GET /api/first-run/check-paths[?mediaRoot=]. Only paths under /media are writable. */
export function checkPathsReply(mediaRoot: string | null): MockReply {
  const path = mediaRoot ?? '/media';
  return {
    status: 200,
    body: {
      configDir: { path: '/config', status: 'writable' },
      mediaRoot: { path, status: path.startsWith('/media') ? 'writable' : 'missing' },
      configEnvSet: true,
      mediaEnvSet: false,
    },
  };
}

export const suwayomiSettingsFixture = {
  enabled: false,
  baseUrl: '',
  authMode: 'none',
  username: '',
  password: '',
  preferredSources: [],
  maxEnqueuePerSeriesPerCycle: 5,
  maxConcurrentDownloads: 3,
};

export const suwayomiTestFixture = { ok: true, version: 'v2.1.1867', sourceCount: 4 };
