import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Auth from '@/screens/settings/Auth';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { server } from '../../mocks/server';
import { http, HttpResponse } from 'msw';

jest.mock('@/auth/token-store', () => ({
  tokenStore: {
    load: jest.fn().mockResolvedValue({
      serverUrl: 'https://srv',
      token: 't',
      refreshToken: 'r',
      expiresAt: '2999-01-01T00:00:00Z',
      certFingerprint: null,
    }),
    save: jest.fn(),
    clear: jest.fn(),
  },
}));

const oidc = {
  enabled: true,
  issuer: 'https://auth.home.lan/o/bookkeeprr/',
  clientId: 'bookkeeprr',
  clientSecret: '••••••••',
  scopes: ['openid', 'profile'],
  buttonLabel: 'Sign in with SSO',
  usernameClaim: 'preferred_username',
  emailClaim: 'email',
  groupsClaim: 'groups',
  allowedGroups: [],
  adminGroups: ['admins'],
  autoCreateUsers: true,
  localLoginDisabled: false,
};
const fwd = {
  enabled: false,
  trustedProxies: ['10.0.0.0/8'],
  userHeader: 'Remote-User',
  emailHeader: 'Remote-Email',
  groupsHeader: 'Remote-Groups',
  autoCreateUsers: false,
  allowedGroups: [],
  adminGroups: [],
};
const ready = {
  ready: true,
  peerIp: '10.0.0.5',
  clientIp: '10.0.0.5',
  peerInTrustedProxies: true,
  userHeaderName: 'Remote-User',
  userHeaderPresent: true,
  userHeaderValue: 'paul',
};

type Over = {
  oidc?: Partial<typeof oidc>;
  fwd?: Record<string, unknown>;
  fwdResponse?: Record<string, unknown>;
  url?: { url: string | null; effective: string };
  role?: 'admin' | 'user';
};

/** Admin endpoints; per-test overrides go first so they win. */
function endpoints(over: Over = {}) {
  server.use(
    http.get('https://srv/api/mobile/me', () =>
      HttpResponse.json({
        id: 1,
        username: 'admin',
        email: null,
        displayName: null,
        role: over.role ?? 'admin',
      }),
    ),
    http.get('https://srv/api/auth/oidc/config', () =>
      HttpResponse.json({ config: { ...oidc, ...over.oidc } }),
    ),
    http.get('https://srv/api/auth/forward-auth/config', () =>
      HttpResponse.json({ config: { ...fwd, ...over.fwd }, ...over.fwdResponse }),
    ),
    http.get('https://srv/api/settings/public-url', () =>
      HttpResponse.json(over.url ?? { url: null, effective: 'https://books.home.lan' }),
    ),
  );
}

function renderAuth() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <Auth />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

async function renderReady() {
  await renderAuth();
  await screen.findByTestId('fwd-validate');
}

const press = (id: string) =>
  act(async () => {
    await fireEvent.press(screen.getByTestId(id));
  });
const type = (id: string, v: string) =>
  act(async () => {
    await fireEvent.changeText(screen.getByTestId(id), v);
  });
const save = async () => {
  await press('save-bar-save');
};
const checked = (id: string) => screen.getByTestId(id).props.accessibilityState.checked;

// --- layout ------------------------------------------------------------------

it('stacks the address, password, OpenID Connect and reverse-proxy cards on one page', async () => {
  endpoints();
  await renderReady();
  expect(screen.getByText('Server address')).toBeTruthy();
  expect(screen.getByText('Email and password')).toBeTruthy();
  expect(screen.getByText('OpenID Connect')).toBeTruthy();
  expect(screen.getByText('Reverse-proxy headers')).toBeTruthy();
  // The old tabs are gone.
  expect(screen.queryByTestId('auth-tab-oidc')).toBeNull();
  expect(screen.queryByTestId('auth-tab-forward')).toBeNull();
  // Nothing changed: no save bar.
  expect(screen.queryByTestId('save-bar')).toBeNull();
});

it('shows the OpenID Connect fields only while it is switched on', async () => {
  endpoints({ oidc: { enabled: false } });
  await renderReady();
  expect(screen.queryByTestId('oidc-issuer')).toBeNull();
  await press('oidc-enabled');
  expect(screen.getByTestId('oidc-issuer')).toBeTruthy();
  expect(screen.getByTestId('save-bar')).toBeTruthy();
});

it('a non-admin sees a read-only note instead of the forms', async () => {
  endpoints({ role: 'user' });
  await renderAuth();
  await waitFor(() => expect(screen.getByTestId('auth-readonly-note')).toBeTruthy());
  expect(screen.queryByTestId('oidc-issuer')).toBeNull();
});

it('shows the redirect URL for the address the server reports', async () => {
  endpoints({ url: { url: null, effective: 'https://books.home.lan/' } });
  await renderReady();
  expect(
    within(screen.getByTestId('oidc-redirect')).getByText(
      'https://books.home.lan/api/auth/oidc/callback',
    ),
  ).toBeTruthy();
});

// --- OpenID Connect -----------------------------------------------------------

it('saves an edited issuer once and never sends an untouched secret', async () => {
  let patched: Record<string, unknown> | null = null;
  endpoints();
  server.use(
    http.patch('https://srv/api/auth/oidc/config', async ({ request }) => {
      patched = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ config: { ...oidc, issuer: 'https://new.example.com' } });
    }),
  );
  await renderReady();
  await type('oidc-issuer', 'https://new.example.com');
  await save();
  await waitFor(() => expect(patched?.issuer).toBe('https://new.example.com'));
  // Empty means "keep the stored secret" on the server.
  expect(patched!.clientSecret).toBe('');
  await waitFor(() => expect(screen.queryByTestId('save-bar')).toBeNull());
});

it('sends a replaced client secret', async () => {
  let patched: Record<string, unknown> | null = null;
  endpoints();
  server.use(
    http.patch('https://srv/api/auth/oidc/config', async ({ request }) => {
      patched = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ config: oidc });
    }),
  );
  await renderReady();
  expect(screen.getByTestId('oidc-secret-stored')).toBeTruthy();
  await press('oidc-secret-replace');
  await type('oidc-secret-input', 'new-secret');
  await save();
  await waitFor(() => expect(patched?.clientSecret).toBe('new-secret'));
});

it('blocks saving an issuer that is not https, with the reason in the save bar', async () => {
  endpoints();
  await renderReady();
  await type('oidc-issuer', 'http://insecure.example.com');
  expect(screen.getByText('The issuer URL must start with https://')).toBeTruthy();
  expect(
    within(screen.getByTestId('save-bar')).getByText('Fix the issuer URL before saving'),
  ).toBeTruthy();
  expect(screen.getByTestId('save-bar-save').props.accessibilityState.disabled).toBe(true);
});

it('Discard puts every card back and hides the save bar', async () => {
  endpoints();
  await renderReady();
  await type('oidc-issuer', 'https://other.example.com');
  await type('public-url', 'https://x.example.com');
  await press('save-bar-discard');
  expect(screen.queryByTestId('save-bar')).toBeNull();
  expect(screen.getByTestId('oidc-issuer').props.value).toBe(oidc.issuer);
  expect(screen.getByTestId('public-url').props.value).toBe('');
});

it('Test connection reports discovery success and marks the provider tested', async () => {
  endpoints();
  let body: Record<string, unknown> | null = null;
  server.use(
    http.post('https://srv/api/auth/oidc/test', async ({ request }) => {
      body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({
        ok: true,
        issuer: oidc.issuer,
        authorizationEndpoint: null,
        tokenEndpoint: 'https://auth.home.lan/token',
        jwksUri: null,
      });
    }),
  );
  await renderReady();
  expect(screen.getByText('Not tested')).toBeTruthy();
  await press('oidc-test');
  await screen.findByTestId('oidc-test-ok');
  expect(screen.getByText('Discovery OK')).toBeTruthy();
  expect(screen.getByText('Tested')).toBeTruthy();
  // A stored secret is sent as the sentinel so the server uses its own.
  expect(body).toMatchObject({
    issuer: oidc.issuer,
    clientId: 'bookkeeprr',
    clientSecret: '••••••••',
  });
});

it('Test connection reports a discovery failure with the server detail', async () => {
  endpoints();
  server.use(
    http.post('https://srv/api/auth/oidc/test', () =>
      HttpResponse.json(
        { ok: false, error: 'discovery_failed', detail: 'ENOTFOUND' },
        { status: 502 },
      ),
    ),
  );
  await renderReady();
  await press('oidc-test');
  await screen.findByTestId('oidc-test-fail');
  expect(screen.getByText('Discovery failed: ENOTFOUND')).toBeTruthy();
});

// --- password sign-in ---------------------------------------------------------

it('password sign-in cannot be turned off until single sign-on is set up', async () => {
  endpoints({ oidc: { enabled: false } });
  await renderReady();
  expect(screen.getByText('Set up single sign-on before turning this off.')).toBeTruthy();
  expect(screen.getByTestId('password-signin').props.accessibilityState.disabled).toBe(true);
});

it('turning password sign-in off saves SSO only and explains the break-glass setting', async () => {
  let patched: Record<string, unknown> | null = null;
  endpoints();
  server.use(
    http.patch('https://srv/api/auth/oidc/config', async ({ request }) => {
      patched = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ config: { ...oidc, localLoginDisabled: true } });
    }),
  );
  await renderReady();
  expect(checked('password-signin')).toBe(true);
  await press('password-signin');
  expect(checked('password-signin')).toBe(false);
  expect(screen.getByText('Only single sign-on can sign in.')).toBeTruthy();
  expect(screen.getByText(/BOOKKEEPRR_ALLOW_LOCAL_LOGIN=1/)).toBeTruthy();
  await save();
  await waitFor(() => expect(patched?.localLoginDisabled).toBe(true));
});

it('shows password sign-in as off when the server stores SSO only', async () => {
  endpoints({ oidc: { localLoginDisabled: true } });
  await renderReady();
  expect(checked('password-signin')).toBe(false);
  expect(screen.getByTestId('password-off-note')).toBeTruthy();
});

// --- server address -----------------------------------------------------------

it('shows the detected address as a hint and saves a valid public URL', async () => {
  let put: Record<string, unknown> | null = null;
  endpoints();
  server.use(
    http.put('https://srv/api/settings/public-url', async ({ request }) => {
      put = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({
        url: 'https://books.example.com',
        effective: 'https://books.example.com',
      });
    }),
  );
  await renderReady();
  expect(screen.getByText('Detected: https://books.home.lan')).toBeTruthy();
  await type('public-url', ' https://books.example.com ');
  await save();
  await waitFor(() => expect(put).toEqual({ url: 'https://books.example.com' }));
  await waitFor(() => expect(screen.queryByTestId('save-bar')).toBeNull());
});

it('clearing the public URL saves null (detect it)', async () => {
  let put: Record<string, unknown> | null = null;
  endpoints({ url: { url: 'https://books.example.com', effective: 'https://books.example.com' } });
  server.use(
    http.put('https://srv/api/settings/public-url', async ({ request }) => {
      put = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ url: null, effective: 'https://books.home.lan' });
    }),
  );
  await renderReady();
  await type('public-url', '');
  await save();
  await waitFor(() => expect(put).toEqual({ url: null }));
});

it('blocks a public URL with a path', async () => {
  endpoints();
  await renderReady();
  await type('public-url', 'https://books.example.com/app');
  expect(screen.getByText('Use an address like https://books.example.com (no path).')).toBeTruthy();
  expect(
    within(screen.getByTestId('save-bar')).getByText('Fix the public URL before saving'),
  ).toBeTruthy();
});

it('keeps a failed card dirty and says which card failed', async () => {
  endpoints();
  server.use(
    http.put('https://srv/api/settings/public-url', () => HttpResponse.json({}, { status: 422 })),
    http.patch('https://srv/api/auth/oidc/config', () =>
      HttpResponse.json({ config: { ...oidc, issuer: 'https://new.example.com' } }),
    ),
  );
  await renderReady();
  await type('public-url', 'https://books.example.com');
  await type('oidc-issuer', 'https://new.example.com');
  await save();
  // The server rejected the address, so it stays editable with the message.
  await waitFor(() =>
    expect(
      screen.getAllByText('Use an address like https://books.example.com (no path).').length,
    ).toBeGreaterThan(0),
  );
  expect(screen.getByTestId('save-bar')).toBeTruthy();
  expect(screen.getByTestId('oidc-issuer').props.value).toBe('https://new.example.com');
});

// --- reverse-proxy sign-in ----------------------------------------------------

async function openFwdHeaders() {
  await press('fwd-headers');
}

it('keeps the enable switch locked until Check this request reports ready', async () => {
  endpoints();
  server.use(
    http.post('https://srv/api/auth/forward-auth/validate', () => HttpResponse.json(ready)),
  );
  await renderReady();
  expect(screen.getByText(/You can only turn this on after a successful check/)).toBeTruthy();
  await press('fwd-enabled');
  expect(checked('fwd-enabled')).toBe(false);

  await press('fwd-validate');
  await screen.findByTestId('fwd-validate-result');
  await press('fwd-enabled');
  expect(checked('fwd-enabled')).toBe(true);
  // Turned on: who can sign in and accounts show.
  expect(screen.getByTestId('fwd-admin-groups-input')).toBeTruthy();
});

it('can always be turned off, without checking first', async () => {
  endpoints({ fwd: { enabled: true } });
  await renderReady();
  await press('fwd-enabled');
  expect(checked('fwd-enabled')).toBe(false);
});

it('shows the check result: peer, trust, header and the peer-address explanation', async () => {
  endpoints();
  server.use(
    http.post('https://srv/api/auth/forward-auth/validate', () =>
      HttpResponse.json({
        ...ready,
        ready: false,
        peerIp: '192.168.1.20',
        peerInTrustedProxies: false,
        secretHeaderRequired: true,
        secretHeaderMatches: false,
      }),
    ),
  );
  await renderReady();
  await press('fwd-validate');
  const box = within(await screen.findByTestId('fwd-validate-result'));
  expect(box.getByText('Reverse-proxy sign-in is not ready')).toBeTruthy();
  expect(box.getByText('192.168.1.20')).toBeTruthy();
  expect(box.getByText('not trusted')).toBeTruthy();
  expect(box.getByText('paul')).toBeTruthy();
  expect(box.getByText('missing or wrong')).toBeTruthy();
  expect(screen.getByText(/must be your proxy's own address/)).toBeTruthy();
});

it('surfaces an invalid_cidr 422 with the offending CIDR', async () => {
  endpoints();
  server.use(
    http.patch('https://srv/api/auth/forward-auth/config', () =>
      HttpResponse.json({ error: 'invalid_cidr', invalidCidrs: ['10.0.0.0/33'] }, { status: 422 }),
    ),
  );
  await renderReady();
  await openFwdHeaders();
  await type('fwd-user-header', 'X-User');
  await save();
  expect(await screen.findByTestId('fwd-save-error')).toBeTruthy();
  expect(screen.getByText(/10\.0\.0\.0\/33/)).toBeTruthy();
});

it('shows why the gate refused to turn reverse-proxy sign-in on', async () => {
  endpoints({ fwd: { enabled: true } });
  server.use(
    http.patch('https://srv/api/auth/forward-auth/config', () =>
      HttpResponse.json({ ...ready, ready: false, peerInTrustedProxies: false }, { status: 422 }),
    ),
  );
  await renderReady();
  await press('fwd-auto-create');
  await save();
  const err = await screen.findByTestId('fwd-save-error');
  expect(within(err).getByText(/Cannot turn on reverse-proxy sign-in/)).toBeTruthy();
  expect(within(err).getByText(/trusted: no/)).toBeTruthy();
});

it('trusted proxies are chips: add by typing, remove with the cross', async () => {
  let patched: Record<string, unknown> | null = null;
  endpoints();
  server.use(
    http.patch('https://srv/api/auth/forward-auth/config', async ({ request }) => {
      patched = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ config: fwd });
    }),
  );
  await renderReady();
  await type('fwd-trusted-proxies-input', '172.16.0.0/12,');
  expect(screen.getByText('172.16.0.0/12')).toBeTruthy();
  await press('fwd-trusted-proxies-chip-10.0.0.0/8');
  await save();
  await waitFor(() => expect(patched?.trustedProxies).toEqual(['172.16.0.0/12']));
});

describe('the shared secret', () => {
  const withSecret = {
    secretHeaderName: 'X-Proxy-Secret',
    secretValue: '••••••••',
  };

  it('sends a stored secret back as "keep" (empty) with its header name', async () => {
    let patched: Record<string, unknown> | null = null;
    endpoints({ fwd: withSecret });
    server.use(
      http.patch('https://srv/api/auth/forward-auth/config', async ({ request }) => {
        patched = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ config: { ...fwd, ...withSecret } });
      }),
    );
    await renderReady();
    expect(screen.getByTestId('fwd-secret-header').props.value).toBe('X-Proxy-Secret');
    expect(screen.getByTestId('fwd-secret-value-stored')).toBeTruthy();
    await type('fwd-secret-header', 'X-Other');
    await save();
    await waitFor(() => expect(patched).not.toBeNull());
    expect(patched!.secretValue).toBe('');
    expect(patched!.secretHeaderName).toBe('X-Other');
  });

  it('offers "Remove shared secret" only when one is saved', async () => {
    endpoints();
    await renderReady();
    expect(screen.queryByTestId('fwd-secret-remove')).toBeNull();
  });

  it('removes the saved secret with an explicit clear, and Keep cancels it', async () => {
    let patched: Record<string, unknown> | null = null;
    let current: Record<string, unknown> = { ...fwd, ...withSecret };
    endpoints();
    server.use(
      http.get('https://srv/api/auth/forward-auth/config', () =>
        HttpResponse.json({ config: current }),
      ),
      http.patch('https://srv/api/auth/forward-auth/config', async ({ request }) => {
        patched = (await request.json()) as Record<string, unknown>;
        current = { ...fwd, secretHeaderName: '', secretValue: '' };
        return HttpResponse.json({ config: current });
      }),
    );
    await renderReady();
    await press('fwd-secret-remove');
    expect(screen.getByTestId('fwd-secret-removing')).toBeTruthy();
    expect(screen.queryByTestId('fwd-secret-header')).toBeNull();
    // Changed my mind.
    await press('fwd-secret-keep');
    expect(screen.getByTestId('fwd-secret-header').props.value).toBe('X-Proxy-Secret');
    await press('fwd-secret-remove');
    await save();
    await waitFor(() => expect(patched).not.toBeNull());
    expect(patched!.secretValue).toBeNull();
    expect(patched!.secretHeaderName).toBe('');
    // After the save there is nothing left to remove.
    await waitFor(() => expect(screen.queryByTestId('fwd-secret-remove')).toBeNull());
  });

  it('after saving a new secret, shows it as stored and offers Remove', async () => {
    let patched: Record<string, unknown> | null = null;
    let current: Record<string, unknown> = fwd;
    endpoints();
    server.use(
      http.get('https://srv/api/auth/forward-auth/config', () =>
        HttpResponse.json({ config: current }),
      ),
      http.patch('https://srv/api/auth/forward-auth/config', async ({ request }) => {
        patched = (await request.json()) as Record<string, unknown>;
        current = { ...fwd, ...withSecret };
        return HttpResponse.json({ config: current });
      }),
    );
    await renderReady();
    await type('fwd-secret-header', 'X-Proxy-Secret');
    await type('fwd-secret-value-input', 'plain-text-secret');
    await save();
    await screen.findByTestId('fwd-secret-remove');
    expect(patched!.secretValue).toBe('plain-text-secret');
    expect(screen.getByTestId('fwd-secret-value-stored')).toBeTruthy();
    expect(screen.queryByDisplayValue('plain-text-secret')).toBeNull();
  });
});

describe('the untrusted proxy warning', () => {
  it('is absent unless the server saw an untrusted proxy', async () => {
    endpoints();
    await renderReady();
    expect(screen.queryByTestId('fwd-proxy-warning')).toBeNull();
  });

  it('shows the peer address and the client-IP-only fix', async () => {
    endpoints({
      fwdResponse: {
        proxyWarning: { peerIp: '172.17.0.1', detectedAt: '2026-11-21T00:00:00.000Z' },
      },
    });
    await renderReady();
    expect(screen.getByTestId('fwd-proxy-warning')).toBeTruthy();
    expect(screen.getAllByText(/172\.17\.0\.1/).length).toBeGreaterThan(0);
    expect(screen.getByText(/BOOKKEEPRR_TRUSTED_PROXIES=172\.17\.0\.1/)).toBeTruthy();
    expect(screen.getByText(/only if this proxy also signs users in/i)).toBeTruthy();
    expect(screen.queryByTestId('fwd-proxy-forward-auth-risk')).toBeNull();
  });

  it('with reverse-proxy sign-in on, says a trusted proxy can sign in as anyone', async () => {
    endpoints({
      fwd: { enabled: true },
      fwdResponse: {
        proxyWarning: { peerIp: '172.17.0.1', detectedAt: '2026-11-21T00:00:00.000Z' },
      },
    });
    await renderReady();
    expect(screen.getByTestId('fwd-proxy-forward-auth-risk')).toBeTruthy();
    expect(screen.getByText(/sign in as any user.*shared secret/s)).toBeTruthy();
  });
});
