import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Matcher from '@/screens/settings/Matcher';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { server } from '../../mocks/server';
import { http, HttpResponse } from 'msw';
import { useToasts } from '@/state/toastStore';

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

function renderScreen() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <Matcher />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

const matcherGet = (over: Record<string, unknown> = {}) =>
  http.get('https://srv/api/settings/matcher', () =>
    HttpResponse.json({
      weights: {
        groupTopWeight: 100,
        groupStepDown: 10,
        batchBonus: 30,
        seederMultiplier: 5,
        trustedBonus: 10,
        remakePenalty: -15,
        minSeeders: 1,
      },
      adultFilter: { enabled: true, blockedCategories: ['4_1', '4_2'] },
      autoReplay: false,
      ...over,
    }),
  );

async function mount() {
  server.use(adminMe());
  await act(async () => {
    await renderScreen();
  });
  await waitFor(() => expect(screen.getByTestId('matcher-scoring')).toBeTruthy());
}

const press = async (id: string) => {
  await act(async () => {
    await fireEvent.press(screen.getByTestId(id));
  });
};

beforeEach(() => {
  mockNavigate.mockClear();
  mockGoBack.mockClear();
});

it('renders scoring, adult content and replay cards from the server values', async () => {
  server.use(matcherGet());
  await mount();
  expect(screen.getByTestId('matcher-weight-groupTopWeight-input').props.value).toBe('100');
  expect(screen.getByTestId('matcher-weight-remakePenalty-input').props.value).toBe('-15');
  expect(screen.getByTestId('matcher-adult-categories-chip-4_1')).toBeTruthy();
  expect(screen.getByTestId('matcher-adult-categories-chip-4_2')).toBeTruthy();
  expect(screen.queryByTestId('save-bar')).toBeNull();
  // The newest completed fixture run is offered as the latest results.
  await waitFor(() => expect(screen.getByTestId('matcher-latest-run')).toBeTruthy());
  expect(screen.getByTestId('matcher-latest-run')).toHaveTextContent(/Run #12/);
  expect(screen.getByTestId('matcher-latest-run')).toHaveTextContent(/3 flipped/);
  // The grabbing summary row.
  await waitFor(() =>
    expect(screen.getByTestId('matcher-row-auto-grab')).toHaveTextContent(/Dry run off/),
  );
});

it('saving a changed weight PATCHes the full weights and reports the started replay', async () => {
  const cap: { body: Record<string, unknown> | null } = { body: null };
  server.use(
    matcherGet(),
    http.patch('https://srv/api/settings/matcher/weights', async ({ request }) => {
      cap.body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ config: cap.body, autoReplayEnqueued: { runId: 13 } });
    }),
  );
  await mount();

  await press('matcher-weight-batchBonus-inc');
  expect(screen.getByTestId('matcher-weight-batchBonus-input').props.value).toBe('35');
  await press('save-bar-save');

  await waitFor(() => expect(cap.body).not.toBeNull());
  expect(cap.body).toEqual({
    groupTopWeight: 100,
    groupStepDown: 10,
    batchBonus: 35,
    seederMultiplier: 5,
    trustedBonus: 10,
    remakePenalty: -15,
    minSeeders: 1,
  });
  await waitFor(() =>
    expect(useToasts.getState().toasts.some((x) => x.sub === 'Replay #13 started')).toBe(true),
  );
});

it('Reset puts the scoring defaults back and marks the form unsaved', async () => {
  server.use(
    matcherGet({
      weights: {
        groupTopWeight: 40,
        groupStepDown: 2,
        batchBonus: 1,
        seederMultiplier: 9,
        trustedBonus: 0,
        remakePenalty: 0,
        minSeeders: 1,
      },
    }),
  );
  await mount();
  await press('matcher-scoring-reset');
  expect(screen.getByTestId('matcher-weight-groupTopWeight-input').props.value).toBe('100');
  expect(screen.getByTestId('matcher-weight-remakePenalty-input').props.value).toBe('-15');
  expect(screen.getByTestId('save-bar')).toBeTruthy();
});

it('the adult filter saves its switch and categories only when they change', async () => {
  let weights = 0;
  const cap: { body: Record<string, unknown> | null } = { body: null };
  server.use(
    matcherGet(),
    http.patch('https://srv/api/settings/matcher/weights', () => {
      weights += 1;
      return HttpResponse.json({ config: {} });
    }),
    http.patch('https://srv/api/settings/matcher/adult-filter', async ({ request }) => {
      cap.body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ config: cap.body });
    }),
  );
  await mount();

  await press('matcher-adult-categories-remove-4_1');
  await act(async () => {
    await fireEvent.changeText(screen.getByTestId('matcher-adult-categories-input'), '4_9,');
  });
  await press('save-bar-save');

  await waitFor(() => expect(cap.body).not.toBeNull());
  expect(cap.body).toEqual({ enabled: true, blockedCategories: ['4_2', '4_9'] });
  expect(weights).toBe(0);
});

it('switching the adult filter off dims the category list and saves enabled false', async () => {
  const cap: { body: Record<string, unknown> | null } = { body: null };
  server.use(
    matcherGet(),
    http.patch('https://srv/api/settings/matcher/adult-filter', async ({ request }) => {
      cap.body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ config: cap.body });
    }),
  );
  await mount();
  await press('matcher-adult-enabled');
  await press('save-bar-save');
  await waitFor(() => expect(cap.body).not.toBeNull());
  expect(cap.body).toEqual({ enabled: false, blockedCategories: ['4_1', '4_2'] });
});

it('Replay after saving saves immediately', async () => {
  const cap: { body: Record<string, unknown> | null } = { body: null };
  server.use(
    matcherGet(),
    http.patch('https://srv/api/settings/matcher/auto-replay', async ({ request }) => {
      cap.body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ enabled: true });
    }),
  );
  await mount();
  await press('matcher-auto-replay');
  await waitFor(() => expect(cap.body).toEqual({ enabled: true }));
  // Not part of the unsaved changes.
  expect(screen.queryByTestId('save-bar')).toBeNull();
});

it('Run replay posts the chosen window', async () => {
  const cap: { body: Record<string, unknown> | null } = { body: null };
  server.use(
    matcherGet(),
    http.post('https://srv/api/settings/matcher/replays', async ({ request }) => {
      cap.body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ runId: 14 });
    }),
  );
  await mount();
  await press('matcher-look-30');
  await press('matcher-run-replay');
  await waitFor(() => expect(cap.body).toEqual({ windowDays: 30 }));
  await waitFor(() =>
    expect(useToasts.getState().toasts.some((x) => x.message === 'Replay started')).toBe(true),
  );
});

it('Run replay with All posts a null window and says when one is already running', async () => {
  const cap: { body: Record<string, unknown> | null } = { body: null };
  server.use(
    matcherGet(),
    http.post('https://srv/api/settings/matcher/replays', async ({ request }) => {
      cap.body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ error: 'run-in-progress', runId: 9 }, { status: 409 });
    }),
  );
  await mount();
  await press('matcher-look-all');
  await press('matcher-run-replay');
  await waitFor(() => expect(cap.body).toEqual({ windowDays: null }));
  await waitFor(() =>
    expect(
      useToasts.getState().toasts.some((x) => x.message === 'A replay is already running'),
    ).toBe(true),
  );
});

it('Run replay is off while there are unsaved changes', async () => {
  server.use(matcherGet());
  await mount();
  await press('matcher-weight-groupTopWeight-inc');
  expect(screen.getByTestId('matcher-run-replay').props.accessibilityState.disabled).toBe(true);
  expect(
    screen.getByText('A replay uses the saved settings. Save your changes first.'),
  ).toBeTruthy();
});

it('links to history, the latest run and Automatic grabbing', async () => {
  server.use(matcherGet());
  await mount();
  await press('matcher-replay-history');
  expect(mockNavigate).toHaveBeenCalledWith('MatcherReplays');
  await waitFor(() => expect(screen.getByTestId('matcher-latest-run')).toBeTruthy());
  await press('matcher-latest-run');
  expect(mockNavigate).toHaveBeenCalledWith('MatcherRun', { runId: 12 });
  await press('matcher-row-auto-grab');
  expect(mockNavigate).toHaveBeenCalledWith('AutoGrab');
});

it('a rejected save keeps the form and toasts the server message', async () => {
  server.use(
    matcherGet(),
    http.patch('https://srv/api/settings/matcher/weights', () =>
      HttpResponse.json({ error: 'remakePenalty must be <= 0' }, { status: 422 }),
    ),
  );
  await mount();
  await press('matcher-weight-trustedBonus-inc');
  await press('save-bar-save');
  await waitFor(() => expect(useToasts.getState().toasts.some((x) => x.tone === 'err')).toBe(true));
  expect(screen.getByTestId('save-bar')).toBeTruthy();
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
    matcherGet(),
  );
  await act(async () => {
    await renderScreen();
  });
  await waitFor(() => expect(screen.getByTestId('matcher-readonly-note')).toBeTruthy());
  expect(screen.queryByTestId('matcher-scoring')).toBeNull();
});

it('shows a retry when the settings cannot load', async () => {
  server.use(
    adminMe(),
    http.get('https://srv/api/settings/matcher', () => HttpResponse.json({}, { status: 500 })),
  );
  await act(async () => {
    await renderScreen();
  });
  await waitFor(() => expect(screen.getByTestId('matcher-error')).toBeTruthy());
});
