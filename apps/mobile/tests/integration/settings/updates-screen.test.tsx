import { Linking } from 'react-native';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Updates from '@/screens/settings/Updates';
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

const adminMe = () =>
  http.get('https://srv/api/mobile/me', () =>
    HttpResponse.json({ id: 1, username: 'admin', email: null, displayName: null, role: 'admin' }),
  );

const defaultConfig: {
  frequency: 'off' | 'hourly' | 'daily' | 'weekly';
  behavior: 'notify' | 'auto-download' | 'auto-install';
  notifyOnIntegrations: boolean;
  showChangelogOnFirstLaunch: boolean;
} = {
  frequency: 'daily',
  behavior: 'notify',
  notifyOnIntegrations: false,
  showChangelogOnFirstLaunch: true,
};

const defaultState: Record<
  | 'latestVersion'
  | 'latestReleaseUrl'
  | 'latestReleaseBody'
  | 'latestPublishedAt'
  | 'fetchedAt'
  | 'fetchError',
  string | null
> = {
  latestVersion: null,
  latestReleaseUrl: null,
  latestReleaseBody: null,
  latestPublishedAt: null,
  fetchedAt: null,
  fetchError: null,
};

const defaultBuildInfo = {
  version: '1.2.3',
  commit: 'abc1234',
  builtAt: '2026-06-01T00:00:00Z',
  channel: 'stable',
  runtime: 'Node 22 · Next 16 · React 19',
  uptime: 100,
};

type Over = {
  state?: Partial<typeof defaultState>;
  config?: Partial<typeof defaultConfig>;
  updateAvailable?: boolean;
  deploymentMode?: 'docker' | 'kubernetes' | 'standalone';
};

// GET /api/updates is the real combined-overview route the screen loads from.
const updatesOverview = (over: Over = {}) =>
  http.get('https://srv/api/updates', () =>
    HttpResponse.json({
      buildInfo: defaultBuildInfo,
      state: { ...defaultState, ...over.state },
      config: { ...defaultConfig, ...over.config },
      deploymentMode: over.deploymentMode ?? 'docker',
      updateAvailable: over.updateAvailable ?? false,
      lastSeenVersion: null,
    }),
  );

function renderScreen() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <Updates />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

const press = async (id: string) => {
  const el = await screen.findByTestId(id);
  await act(async () => {
    await fireEvent.press(el);
  });
};
const selected = (id: string) => screen.getByTestId(id).props.accessibilityState.selected;

const NEW_STATE = {
  latestVersion: 'v1.3.0',
  latestReleaseUrl: 'https://github.com/x/releases/v1.3.0',
  latestReleaseBody:
    '## Features\n- Suwayomi chapter downloads\n- **AI agents** over MCP\n## Fixes\n- Reader resumes',
  latestPublishedAt: '2026-06-09T00:00:00Z',
  fetchedAt: '2026-06-09T00:00:00Z',
  fetchError: null,
};

it('loads on a server outside a container (deployment mode standalone)', async () => {
  // GET /api/updates reports the effective mode: docker, kubernetes or
  // standalone (a plain process). Standalone once failed to parse and the page
  // showed "Couldn't load update settings".
  server.use(
    adminMe(),
    updatesOverview({ state: NEW_STATE, updateAvailable: true, deploymentMode: 'standalone' }),
  );
  await renderScreen();
  await screen.findByTestId('updates-frequency-weekly');
  expect(screen.queryByText("Couldn't load update settings")).toBeNull();
  // Nothing forced: the override control shows Detect.
  expect(selected('updates-deployment-auto')).toBe(true);
  expect(screen.getByTestId('updates-install-hint')).toBeTruthy();
});

it('reflects the saved config and deployment mode, and saves a change at once', async () => {
  let patchBody: Record<string, unknown> | null = null;
  server.use(
    adminMe(),
    updatesOverview({ deploymentMode: 'docker' }),
    http.patch('https://srv/api/settings/updates', async ({ request }) => {
      patchBody = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ config: { ...defaultConfig, ...patchBody } });
    }),
  );
  await renderScreen();
  await screen.findByTestId('updates-frequency-weekly');
  expect(selected('updates-frequency-daily')).toBe(true);
  expect(selected('updates-behavior-notify')).toBe(true);
  expect(selected('updates-deployment-docker')).toBe(true);
  expect(selected('updates-deployment-auto')).toBe(false);

  await press('updates-frequency-weekly');
  // Shown straight away, and only the changed field is PATCHed (no Save button).
  expect(selected('updates-frequency-weekly')).toBe(true);
  await waitFor(() => expect(patchBody).toEqual({ frequency: 'weekly' }));
  expect(screen.queryByTestId('updates-save')).toBeNull();
});

it('puts a choice back and says so when the server refuses it', async () => {
  server.use(
    adminMe(),
    updatesOverview(),
    http.patch('https://srv/api/settings/updates', () => HttpResponse.json({}, { status: 500 })),
  );
  await renderScreen();
  await press('updates-frequency-weekly');
  expect(await screen.findByTestId('updates-save-error')).toBeTruthy();
  await waitFor(() => expect(selected('updates-frequency-daily')).toBe(true));
});

it('the two switches save their own field', async () => {
  const bodies: Record<string, unknown>[] = [];
  server.use(
    adminMe(),
    updatesOverview(),
    http.patch('https://srv/api/settings/updates', async ({ request }) => {
      const b = (await request.json()) as Record<string, unknown>;
      bodies.push(b);
      return HttpResponse.json({ config: { ...defaultConfig, ...b } });
    }),
  );
  await renderScreen();
  await press('updates-toggle-changelog');
  await press('updates-toggle-integrations');
  await waitFor(() =>
    expect(bodies).toEqual([{ showChangelogOnFirstLaunch: false }, { notifyOnIntegrations: true }]),
  );
});

it('notes that Download and Install fall back to telling you', async () => {
  server.use(adminMe(), updatesOverview({ config: { behavior: 'auto-install' } }));
  await renderScreen();
  expect(
    await screen.findByText("Not supported on this deployment yet, so you'll just be told."),
  ).toBeTruthy();
});

it('changing the deployment mode PATCHes it', async () => {
  let body: unknown = null;
  server.use(
    adminMe(),
    updatesOverview(),
    http.patch('https://srv/api/settings/deployment-mode', async ({ request }) => {
      body = await request.json();
      return HttpResponse.json({ mode: 'kubernetes' });
    }),
  );
  await renderScreen();
  await press('updates-deployment-kubernetes');
  await waitFor(() => expect(body).toEqual({ mode: 'kubernetes' }));
});

it('says you are up to date, with the running version', async () => {
  server.use(adminMe(), updatesOverview());
  await renderScreen();
  expect(await screen.findByText("You're up to date")).toBeTruthy();
  expect(screen.getByText('Running v1.2.3 (abc1234)')).toBeTruthy();
  expect(screen.queryByTestId('updates-whats-new')).toBeNull();
});

it('announces a new version with how to install it for this deployment', async () => {
  server.use(
    adminMe(),
    updatesOverview({ state: NEW_STATE, updateAvailable: true, deploymentMode: 'docker' }),
  );
  await renderScreen();
  expect(await screen.findByText('v1.3.0 is available')).toBeTruthy();
  expect(screen.getByTestId('updates-install-hint').props.children).toMatch(/docker compose pull/);
});

it('tells Kubernetes users to update through their orchestrator', async () => {
  server.use(
    adminMe(),
    updatesOverview({ state: NEW_STATE, updateAvailable: true, deploymentMode: 'kubernetes' }),
  );
  await renderScreen();
  await screen.findByText('v1.3.0 is available');
  expect(screen.getByTestId('updates-install-hint').props.children).toMatch(/orchestrator/);
});

it("What's new shows the release notes as headings and bullets", async () => {
  server.use(adminMe(), updatesOverview({ state: NEW_STATE, updateAvailable: true }));
  await renderScreen();
  await press('updates-whats-new');
  const sheet = within(await screen.findByTestId('updates-notes-sheet'));
  expect(sheet.getByText("What's new in v1.3.0")).toBeTruthy();
  expect(sheet.getByText('Suwayomi chapter downloads')).toBeTruthy();
  expect(sheet.getByText('AI agents over MCP')).toBeTruthy();
  expect(sheet.getByText('Fixes')).toBeTruthy();
});

it('GitHub opens the release page', async () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  server.use(adminMe(), updatesOverview({ state: NEW_STATE, updateAvailable: true }));
  await renderScreen();
  await press('updates-github');
  expect(open).toHaveBeenCalledWith('https://github.com/x/releases/v1.3.0');
  open.mockRestore();
});

it('says it could not check, with the reason', async () => {
  server.use(
    adminMe(),
    updatesOverview({ state: { fetchError: 'getaddrinfo ENOTFOUND api.github.com' } }),
  );
  await renderScreen();
  expect(await screen.findByText("Couldn't check for updates")).toBeTruthy();
  expect(screen.getByText('getaddrinfo ENOTFOUND api.github.com')).toBeTruthy();
});

it('Check now POSTs a check and then shows the new version', async () => {
  let checked = false;
  server.use(
    adminMe(),
    http.get('https://srv/api/updates', () =>
      HttpResponse.json({
        buildInfo: defaultBuildInfo,
        state: checked ? NEW_STATE : defaultState,
        config: defaultConfig,
        deploymentMode: 'docker',
        updateAvailable: checked,
        lastSeenVersion: null,
      }),
    ),
    http.post('https://srv/api/updates/check', () => {
      checked = true;
      return HttpResponse.json({ state: NEW_STATE });
    }),
  );
  await renderScreen();
  await screen.findByText("You're up to date");
  await press('updates-check-now');
  expect(await screen.findByText('v1.3.0 is available')).toBeTruthy();
});

it('Check now shows the rate-limit note on 429', async () => {
  server.use(
    adminMe(),
    updatesOverview(),
    http.post('https://srv/api/updates/check', () =>
      HttpResponse.json({ error: 'rate-limited', retryAfterSeconds: 42 }, { status: 429 }),
    ),
  );
  await renderScreen();
  await press('updates-check-now');
  const note = await screen.findByTestId('updates-check-ratelimit');
  expect(within(note).getByText(/try again in 42s/)).toBeTruthy();
});

it('lists the build facts and the channel card', async () => {
  server.use(adminMe(), updatesOverview());
  await renderScreen();
  await screen.findByTestId('fact-server');
  expect(within(screen.getByTestId('fact-server')).getByText('v1.2.3')).toBeTruthy();
  expect(within(screen.getByTestId('fact-commit')).getByText('abc1234')).toBeTruthy();
  expect(within(screen.getByTestId('fact-uptime')).getByText('1m')).toBeTruthy();
  expect(screen.getByTestId('updates-channel-stable')).toBeTruthy();
  expect(within(screen.getByTestId('updates-channel-beta')).getByText('Coming soon')).toBeTruthy();
});

it('a non-admin sees the administrator note', async () => {
  server.use(
    http.get('https://srv/api/mobile/me', () =>
      HttpResponse.json({ id: 2, username: 'sofia', email: null, displayName: null, role: 'user' }),
    ),
  );
  await renderScreen();
  expect(await screen.findByTestId('updates-readonly-note')).toBeTruthy();
});
