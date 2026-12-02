import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AutoGrab from '@/screens/settings/AutoGrab';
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

const mockGoBack = jest.fn();
const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: mockNavigate,
      goBack: mockGoBack,
      reset: jest.fn(),
      replace: jest.fn(),
      push: jest.fn(),
      pop: jest.fn(),
      setOptions: jest.fn(),
      setParams: jest.fn(),
      getParent: jest.fn(() => ({ navigate: jest.fn(), goBack: jest.fn(), reset: jest.fn() })),
      addListener: jest.fn(() => () => undefined),
      removeListener: jest.fn(),
      isFocused: () => true,
    }),
    useRoute: () => ({ params: {}, key: 'mock-route', name: 'MockRoute' }),
    useFocusEffect: (cb: () => void | (() => void)) => {
      cb();
    },
    useNavigationState: () => undefined,
    useIsFocused: () => true,
  };
});

const adminMe = () =>
  http.get('https://srv/api/mobile/me', () =>
    HttpResponse.json({ id: 1, username: 'admin', email: null, displayName: null, role: 'admin' }),
  );

const weights = {
  groupTopWeight: 100,
  groupStepDown: 10,
  batchBonus: 30,
  seederMultiplier: 5,
  trustedBonus: 10,
  remakePenalty: -15,
  minSeeders: 1,
};

const serve = (dryRun = false) =>
  server.use(
    adminMe(),
    http.get('https://srv/api/settings/auto-grab', () =>
      HttpResponse.json({ dryRun, stallTimeoutMinutes: 30 }),
    ),
    http.get('https://srv/api/settings/matcher', () =>
      HttpResponse.json({
        weights,
        adultFilter: { enabled: true, blockedCategories: [] },
        autoReplay: false,
      }),
    ),
  );

function renderScreen() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <AutoGrab />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

async function mount() {
  await act(async () => {
    await renderScreen();
  });
  await waitFor(() => expect(screen.getByTestId('autograb-card')).toBeTruthy());
}

const press = async (id: string) => {
  await act(async () => {
    await fireEvent.press(screen.getByTestId(id));
  });
};

it('shows dry run and the seeder floor from the two settings', async () => {
  serve(false);
  await mount();
  expect(screen.getByTestId('autograb-dryrun').props.accessibilityState?.checked).toBeFalsy();
  expect(screen.getByTestId('autograb-min-seeders-input').props.value).toBe('1');
  expect(screen.getByTestId('autograb-stall-timeout-input').props.value).toBe('30');
  expect(screen.queryByTestId('autograb-dryrun-note')).toBeNull();
  expect(screen.queryByTestId('save-bar')).toBeNull();
});

it('turning dry run on warns and saves only the grab setting', async () => {
  let weightsPatched = false;
  const cap: { body: Record<string, unknown> | null } = { body: null };
  serve(false);
  server.use(
    http.patch('https://srv/api/settings/auto-grab', async ({ request }) => {
      cap.body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ config: { dryRun: true } });
    }),
    http.patch('https://srv/api/settings/matcher/weights', () => {
      weightsPatched = true;
      return HttpResponse.json({ config: weights });
    }),
  );
  await mount();
  await press('autograb-dryrun');
  expect(screen.getByTestId('autograb-dryrun-note')).toHaveTextContent(/Dry run is on/);
  await press('save-bar-save');
  await waitFor(() => expect(cap.body).toEqual({ dryRun: true }));
  expect(weightsPatched).toBe(false);
});

it('changing the minimum seeders saves the full weights with the new floor', async () => {
  let grabPatched = false;
  const cap: { body: Record<string, unknown> | null } = { body: null };
  serve(false);
  server.use(
    http.patch('https://srv/api/settings/auto-grab', () => {
      grabPatched = true;
      return HttpResponse.json({ config: { dryRun: false } });
    }),
    http.patch('https://srv/api/settings/matcher/weights', async ({ request }) => {
      cap.body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ config: cap.body });
    }),
  );
  await mount();
  await press('autograb-min-seeders-inc');
  await press('save-bar-save');
  await waitFor(() => expect(cap.body).toEqual({ ...weights, minSeeders: 2 }));
  expect(grabPatched).toBe(false);
});

it('changing the stall timeout saves only that grab field', async () => {
  let weightsPatched = false;
  const cap: { body: Record<string, unknown> | null } = { body: null };
  serve(false);
  server.use(
    http.patch('https://srv/api/settings/auto-grab', async ({ request }) => {
      cap.body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ config: { dryRun: false, stallTimeoutMinutes: 35 } });
    }),
    http.patch('https://srv/api/settings/matcher/weights', () => {
      weightsPatched = true;
      return HttpResponse.json({ config: weights });
    }),
  );
  await mount();
  await press('autograb-stall-timeout-inc');
  await press('save-bar-save');
  await waitFor(() => expect(cap.body).toEqual({ stallTimeoutMinutes: 35 }));
  expect(weightsPatched).toBe(false);
});

it('an older server without the stall timeout falls back to 30 minutes', async () => {
  server.use(
    adminMe(),
    http.get('https://srv/api/settings/auto-grab', () => HttpResponse.json({ dryRun: false })),
    http.get('https://srv/api/settings/matcher', () =>
      HttpResponse.json({
        weights,
        adultFilter: { enabled: true, blockedCategories: [] },
        autoReplay: false,
      }),
    ),
  );
  await mount();
  expect(screen.getByTestId('autograb-stall-timeout-input').props.value).toBe('30');
});

it('Discard puts the saved values back', async () => {
  serve(false);
  await mount();
  await press('autograb-dryrun');
  await press('save-bar-discard');
  expect(screen.queryByTestId('autograb-dryrun-note')).toBeNull();
  expect(screen.queryByTestId('save-bar')).toBeNull();
});

it('non-admin sees the read-only note', async () => {
  server.use(
    http.get('https://srv/api/mobile/me', () =>
      HttpResponse.json({
        id: 2,
        username: 'reader',
        email: null,
        displayName: null,
        role: 'user',
      }),
    ),
  );
  await act(async () => {
    await renderScreen();
  });
  await waitFor(() => expect(screen.getByTestId('autograb-readonly-note')).toBeTruthy());
});
