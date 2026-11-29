import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Housekeeping from '@/screens/settings/Housekeeping';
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

const housekeepingGet = () =>
  http.get('https://srv/api/settings/housekeeping', () =>
    HttpResponse.json({
      jobs: { terminalDays: 30, errorDays: 90 },
      backups: { daily: 14, monthlyDay1: 12 },
      visibility: { auditRetentionDays: 30, logRetentionDays: 7 },
      releases: { keepPerSeries: 30, olderThanDays: 90 },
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
          <Housekeeping />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

async function mount() {
  server.use(adminMe(), housekeepingGet());
  await act(async () => {
    await renderScreen();
  });
  await waitFor(() => expect(screen.getByTestId('hk-backups')).toBeTruthy());
}

const press = async (id: string) => {
  await act(async () => {
    await fireEvent.press(screen.getByTestId(id));
  });
};

function capture(path: string, reply: Record<string, unknown>) {
  const cap: { body: Record<string, unknown> | null } = { body: null };
  server.use(
    http.patch(`https://srv/api/settings/housekeeping/${path}`, async ({ request }) => {
      cap.body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ config: reply });
    }),
  );
  return cap;
}

it('shows the four sections seeded from the server', async () => {
  await mount();
  expect(screen.getByTestId('hk-backups-daily-input').props.value).toBe('14');
  expect(screen.getByTestId('hk-jobs-errorDays-input').props.value).toBe('90');
  expect(screen.getByTestId('hk-visibility-logRetentionDays-input').props.value).toBe('7');
  expect(screen.getByTestId('hk-releases-keepPerSeries-input').props.value).toBe('30');
  expect(screen.queryByTestId('save-bar')).toBeNull();
});

it('editing finished tasks PATCHes only the jobs section with the full body', async () => {
  const jobs = capture('jobs', { terminalDays: 45, errorDays: 90 });
  const others = ['backups', 'visibility', 'releases'].map((s) => capture(s, {}));
  await mount();
  await act(async () => {
    await fireEvent.changeText(screen.getByTestId('hk-jobs-terminalDays-input'), '45');
  });
  await press('save-bar-save');
  await waitFor(() => expect(jobs.body).toEqual({ terminalDays: 45, errorDays: 90 }));
  expect(others.every((o) => o.body === null)).toBe(true);
  await waitFor(() =>
    expect(
      useToasts.getState().toasts.some((x) => x.message.startsWith('Housekeeping saved')),
    ).toBe(true),
  );
});

it('names every section field correctly when several change at once', async () => {
  const backups = capture('backups', { daily: 14, monthlyDay1: 13 });
  const visibility = capture('visibility', { auditRetentionDays: 31, logRetentionDays: 7 });
  const releases = capture('releases', { keepPerSeries: 30, olderThanDays: 89 });
  await mount();
  await press('hk-backups-monthlyDay1-inc');
  await press('hk-visibility-auditRetentionDays-inc');
  await press('hk-releases-olderThanDays-dec');
  await press('save-bar-save');
  await waitFor(() => expect(backups.body).toEqual({ daily: 14, monthlyDay1: 13 }));
  await waitFor(() =>
    expect(visibility.body).toEqual({ auditRetentionDays: 31, logRetentionDays: 7 }),
  );
  await waitFor(() => expect(releases.body).toEqual({ keepPerSeries: 30, olderThanDays: 89 }));
});

it('typing an out-of-range value clamps it when you leave the field', async () => {
  await mount();
  const input = screen.getByTestId('hk-jobs-terminalDays-input');
  await act(async () => {
    await fireEvent.changeText(input, '0');
  });
  await act(async () => {
    await fireEvent(screen.getByTestId('hk-jobs-terminalDays-input'), 'blur');
  });
  expect(screen.getByTestId('hk-jobs-terminalDays-input').props.value).toBe('1');
});

it('Run now runs the housekeeping job', async () => {
  const cap: { body: Record<string, unknown> | null } = { body: null };
  server.use(
    http.post('https://srv/api/jobs/run', async ({ request }) => {
      cap.body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ ok: true, ran: 1 });
    }),
  );
  await mount();
  await press('housekeeping-run');
  await waitFor(() => expect(cap.body).toEqual({ kind: 'housekeeping' }));
  await waitFor(() =>
    expect(useToasts.getState().toasts.some((x) => x.message === 'Housekeeping finished')).toBe(
      true,
    ),
  );
});

it('a failed run toasts the failure', async () => {
  server.use(
    http.post('https://srv/api/jobs/run', () =>
      HttpResponse.json({ error: 'boom' }, { status: 500 }),
    ),
  );
  await mount();
  await press('housekeeping-run');
  await waitFor(() =>
    expect(useToasts.getState().toasts.some((x) => x.message === 'Housekeeping failed.')).toBe(
      true,
    ),
  );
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
    housekeepingGet(),
  );
  await act(async () => {
    await renderScreen();
  });
  await waitFor(() => expect(screen.getByTestId('housekeeping-readonly-note')).toBeTruthy());
  expect(screen.queryByTestId('hk-backups')).toBeNull();
});

it('shows a retry when the settings cannot load', async () => {
  server.use(
    adminMe(),
    http.get('https://srv/api/settings/housekeeping', () => HttpResponse.json({}, { status: 500 })),
  );
  await act(async () => {
    await renderScreen();
  });
  await waitFor(() => expect(screen.getByTestId('housekeeping-error')).toBeTruthy());
});
