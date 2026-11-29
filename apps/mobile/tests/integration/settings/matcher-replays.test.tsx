import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import MatcherReplays from '@/screens/settings/MatcherReplays';
import MatcherRun from '@/screens/settings/MatcherRun';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { server } from '../../mocks/server';
import { fixtureReplayRuns } from '../../mocks/fixtures';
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
    useRoute: () => ({ params: { runId: 12 }, key: 'mock-route', name: 'MockRoute' }),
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

function renderScreen(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

const press = async (id: string) => {
  await act(async () => {
    await fireEvent.press(screen.getByTestId(id));
  });
};

beforeEach(() => {
  mockNavigate.mockClear();
});

describe('replay history', () => {
  it('lists the runs newest first with window, counts and a status badge', async () => {
    server.use(adminMe());
    await act(async () => {
      await renderScreen(<MatcherReplays />);
    });
    await waitFor(() => expect(screen.getByTestId('replay-history-list')).toBeTruthy());

    const completed = screen.getByTestId('replay-run-12');
    expect(completed).toHaveTextContent(/Run #12/);
    expect(completed).toHaveTextContent(/Last 90 days · 184 evaluated · 3 flipped · 21 rescored/);
    expect(completed).toHaveTextContent(/COMPLETED/);

    const failed = screen.getByTestId('replay-run-11');
    expect(failed).toHaveTextContent(/All retained/);
    expect(failed).toHaveTextContent(/FAILED/);
    expect(failed).toHaveTextContent(/release history table locked/);
  });

  it('opens a run', async () => {
    server.use(adminMe());
    await act(async () => {
      await renderScreen(<MatcherReplays />);
    });
    await waitFor(() => expect(screen.getByTestId('replay-run-12')).toBeTruthy());
    await press('replay-run-12');
    expect(mockNavigate).toHaveBeenCalledWith('MatcherRun', { runId: 12 });
  });

  it('shows the empty state when nothing has run', async () => {
    server.use(
      adminMe(),
      http.get('https://srv/api/settings/matcher/replays', () => HttpResponse.json({ runs: [] })),
    );
    await act(async () => {
      await renderScreen(<MatcherReplays />);
    });
    await waitFor(() => expect(screen.getByTestId('replay-history-empty')).toBeTruthy());
  });

  it('shows an error state and recovers on retry', async () => {
    server.use(
      adminMe(),
      http.get('https://srv/api/settings/matcher/replays', () =>
        HttpResponse.json({ error: 'boom' }, { status: 500 }),
      ),
    );
    await act(async () => {
      await renderScreen(<MatcherReplays />);
    });
    await waitFor(() => expect(screen.getByTestId('replay-history-error')).toBeTruthy());
    server.use(
      http.get('https://srv/api/settings/matcher/replays', () =>
        HttpResponse.json({ runs: fixtureReplayRuns }),
      ),
    );
    await press('replay-history-retry');
    await waitFor(() => expect(screen.getByTestId('replay-history-list')).toBeTruthy());
  });
});

describe('replay run', () => {
  async function mountRun() {
    server.use(adminMe());
    await act(async () => {
      await renderScreen(<MatcherRun />);
    });
    await waitFor(() => expect(screen.getByTestId('replay-detail')).toBeTruthy());
  }

  it('summarises the run and lists the flipped decisions with their outcome', async () => {
    await mountRun();
    expect(screen.getByTestId('replay-detail')).toHaveTextContent(/Last 90 days · 184 evaluated/);
    expect(screen.getByTestId('replay-detail')).toHaveTextContent(/All series/);

    const into = screen.getByTestId('replay-detail-row-501');
    expect(into).toHaveTextContent(/\[Ironworks\] Vinland Saga v05 \(2024\) \(Digital\)/);
    expect(into).toHaveTextContent(/Vinland Saga · 12 -> 91/);
    expect(into).toHaveTextContent(/now grabs/);
    expect(screen.getByTestId('replay-detail-row-502')).toHaveTextContent(/no longer grabs/);
    // Adopted, with its release row gone.
    const adopted = screen.getByTestId('replay-detail-row-504');
    expect(adopted).toHaveTextContent(/release #9004/);
    expect(adopted).toHaveTextContent(/adopted/);
    // Only a decision that now grabs and was not adopted can be picked.
    expect(screen.getByTestId('replay-pick-501')).toBeTruthy();
    expect(screen.queryByTestId('replay-pick-502')).toBeNull();
    expect(screen.queryByTestId('replay-pick-504')).toBeNull();
  });

  it('Rescored shows the other decisions', async () => {
    await mountRun();
    await press('replay-tabs-rescored');
    expect(screen.getByTestId('replay-detail-row-503')).toHaveTextContent(/Dune Messiah/);
    expect(screen.queryByTestId('replay-detail-row-501')).toBeNull();
  });

  it('Grab selected adopts the picked decisions', async () => {
    const cap: { body: Record<string, unknown> | null; url: string | null } = {
      body: null,
      url: null,
    };
    server.use(
      http.post('https://srv/api/settings/matcher/replays/12/adopt', async ({ request }) => {
        cap.url = request.url;
        cap.body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ adopted: 1, failed: [] });
      }),
    );
    await mountRun();
    expect(screen.getByTestId('replay-grab').props.accessibilityState.disabled).toBe(true);
    await press('replay-pick-501');
    expect(screen.getByTestId('replay-grab')).toHaveTextContent('Grab 1 selected');
    await press('replay-grab');
    await waitFor(() => expect(cap.body).toEqual({ replayIds: [501] }));
    await waitFor(() =>
      expect(useToasts.getState().toasts.some((x) => x.message === 'Grabbed 1 release')).toBe(true),
    );
  });

  it('reports adoptions that failed', async () => {
    server.use(
      http.post('https://srv/api/settings/matcher/replays/12/adopt', () =>
        HttpResponse.json({
          adopted: 0,
          failed: [{ replayId: 501, error: 'qbt-add-failed: refused' }],
        }),
      ),
    );
    await mountRun();
    await press('replay-pick-501');
    await press('replay-grab');
    await waitFor(() =>
      expect(useToasts.getState().toasts.some((x) => x.message === 'Grabbed 0, 1 failed')).toBe(
        true,
      ),
    );
  });

  it('shows an error state when the run cannot load', async () => {
    server.use(
      adminMe(),
      http.get('https://srv/api/settings/matcher/replays/12', () =>
        HttpResponse.json({ error: 'boom' }, { status: 500 }),
      ),
    );
    await act(async () => {
      await renderScreen(<MatcherRun />);
    });
    await waitFor(() => expect(screen.getByTestId('replay-detail-error')).toBeTruthy());
  });
});
