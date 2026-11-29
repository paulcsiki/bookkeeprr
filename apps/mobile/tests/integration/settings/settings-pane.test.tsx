/**
 * Tablet Settings: the list + page split, the pane header, sub-pages inside the
 * pane, routes that leave it, cross-tab opens, and the single-column fallback.
 * Runs the real Settings stack, so the pages are the phone components.
 */
import { act, render, screen, waitFor, fireEvent } from '@testing-library/react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { useConnectivity } from '@/state/connectivityStore';
import { SettingsStack } from '@/navigation/SettingsStack';
import { server } from '@/../tests/mocks/server';
import { isTabletDevice } from '@/responsive/deviceKind';

// The global setup stubs react-navigation; this suite drives the real stack.
jest.mock('@react-navigation/native', () => jest.requireActual('@react-navigation/native'));

const mockWin = { width: 1180, height: 820 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWin,
}));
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

const Root = createNativeStackNavigator<{ Settings: undefined }>();

async function mount(initialState?: object) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    await render(
      <ThemeProvider>
        <AuthProvider>
          <QueryClientProvider client={qc}>
            <NavigationContainer {...(initialState ? { initialState: initialState as never } : {})}>
              <Root.Navigator screenOptions={{ headerShown: false }}>
                <Root.Screen name="Settings" component={SettingsStack} />
              </Root.Navigator>
            </NavigationContainer>
          </QueryClientProvider>
        </AuthProvider>
      </ThemeProvider>,
    );
  });
}

beforeEach(() => {
  mockWin.width = 1180;
  mockWin.height = 820;
  useConnectivity.setState({ deviceOnline: true, serverReachable: true });
});

describe('two panes (landscape tablet)', () => {
  it('opens on Account: list on the leading side, the page and its header on the trailing side', async () => {
    await mount();
    await waitFor(() => expect(screen.getByTestId('settings-split')).toBeTruthy());
    expect(screen.getByTestId('settings-split-left')).toBeTruthy();
    expect(screen.getByTestId('settings-split-right')).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('screen-mob-account')).toBeTruthy());
    expect(screen.getByTestId('pane-header-title').props.children).toBe('Account');
    expect(screen.queryByTestId('push-bar')).toBeNull();
    expect(screen.getByTestId('settings-profile-card').props.accessibilityState.selected).toBe(
      true,
    );
  });

  it('picking a row swaps the page, retitles the header and marks the row', async () => {
    await mount();
    await waitFor(() => expect(screen.getByTestId('set-nav-users')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('set-nav-users'));
    await waitFor(() => expect(screen.getByTestId('screen-users')).toBeTruthy());
    expect(screen.getByTestId('pane-header-title').props.children).toBe('Users');
    expect(screen.getByTestId('set-nav-users').props.accessibilityState.selected).toBe(true);
    expect(screen.getByTestId('settings-profile-card').props.accessibilityState.selected).toBe(
      false,
    );
    // Admin action sits in the pane header.
    expect(screen.getByTestId('btn-add-user')).toBeTruthy();
  });

  it('pick after pick swaps the page each time; picking the open page returns to its root', async () => {
    await mount();
    await waitFor(() => expect(screen.getByTestId('set-nav-appearance')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('set-nav-appearance'));
    await waitFor(() => expect(screen.getByTestId('screen-appearance')).toBeTruthy());
    expect(screen.getByText(/Applies on this (iPad|tablet)\./)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('set-nav-users'));
    await waitFor(() => expect(screen.getByTestId('screen-users')).toBeTruthy());
    expect(screen.queryByTestId('screen-appearance')).toBeNull();
    await fireEvent.press(screen.getByTestId('btn-add-user'));
    await waitFor(() => expect(screen.getByTestId('screen-create-user')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('set-nav-users'));
    await waitFor(() => expect(screen.getByTestId('screen-users')).toBeTruthy());
    expect(screen.queryByTestId('screen-create-user')).toBeNull();
    expect(screen.queryByTestId('back-button')).toBeNull();
    await fireEvent.press(screen.getByTestId('set-nav-appearance'));
    await waitFor(() => expect(screen.getByTestId('screen-appearance')).toBeTruthy());
    expect(screen.getByTestId('pane-header-title').props.children).toBe('Appearance');
  });

  it('a page push stays inside the pane, shows a back button, and back returns', async () => {
    await mount();
    await waitFor(() => expect(screen.getByTestId('set-nav-users')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('set-nav-users'));
    await waitFor(() => expect(screen.getByTestId('btn-add-user')).toBeTruthy());
    expect(screen.queryByTestId('back-button')).toBeNull();
    await fireEvent.press(screen.getByTestId('btn-add-user'));
    await waitFor(() => expect(screen.getByTestId('screen-create-user')).toBeTruthy());
    expect(screen.getByTestId('pane-header-title').props.children).toBe('Add user');
    // The list is still there and still marks Users.
    expect(screen.getByTestId('set-nav-users').props.accessibilityState.selected).toBe(true);
    await fireEvent.press(screen.getByTestId('back-button'));
    await waitFor(() => expect(screen.getByTestId('screen-users')).toBeTruthy());
  });

  it('Downloads opens as its own full-screen route, outside the pane', async () => {
    await mount();
    await waitFor(() => expect(screen.getByTestId('set-nav-downloads')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('set-nav-downloads'));
    await waitFor(() => expect(screen.getByTestId('screen-downloads')).toBeTruthy());
  });

  it('lists the Suwayomi links row on tablets', async () => {
    await mount();
    await waitFor(() => expect(screen.getByTestId('set-nav-suwayomi-links')).toBeTruthy());
  });

  it('offline: server rows are disabled with "Needs connection"; local rows still open', async () => {
    useConnectivity.setState({ deviceOnline: false, serverReachable: false });
    await mount();
    await waitFor(() => expect(screen.getByTestId('set-nav-updates')).toBeTruthy());
    expect(screen.getByTestId('set-nav-updates').props.accessibilityState.disabled).toBe(true);
    expect(screen.getByTestId('set-nav-appearance').props.accessibilityState.disabled).toBe(false);
    await fireEvent.press(screen.getByTestId('set-nav-appearance'));
    await waitFor(() => expect(screen.getByTestId('screen-appearance')).toBeTruthy());
  });

  it('members get the member note and no admin rows', async () => {
    server.use(
      http.get('https://srv/api/mobile/me', () =>
        HttpResponse.json({ id: 2, username: 'm', email: null, displayName: null, role: 'user' }),
      ),
    );
    await mount();
    await waitFor(() => expect(screen.getByTestId('settings-member-note')).toBeTruthy());
    expect(screen.queryByTestId('set-nav-users')).toBeNull();
    expect(screen.queryByTestId('set-nav-suwayomi-links')).toBeNull();
  });

  it('a page pushed from another tab opens in the pane, not full screen', async () => {
    await mount({
      routes: [
        {
          name: 'Settings',
          state: { index: 1, routes: [{ name: 'SettingsHome' }, { name: 'Updates' }] },
        },
      ],
    });
    await waitFor(() => expect(screen.getByTestId('screen-updates')).toBeTruthy());
    expect(screen.getByTestId('pane-header-title').props.children).toBe('Updates');
    expect(screen.getByTestId('set-nav-updates').props.accessibilityState.selected).toBe(true);
    expect(screen.getByTestId('settings-split')).toBeTruthy();
  });
});

describe('single column (portrait tablet)', () => {
  beforeEach(() => {
    mockWin.width = 834;
    mockWin.height = 1194;
  });

  it('shows the hub list and pushes a page with its push bar in a readable column', async () => {
    await mount();
    await waitFor(() => expect(screen.getByTestId('row-appearance')).toBeTruthy());
    expect(screen.queryByTestId('settings-split')).toBeNull();
    await fireEvent.press(screen.getByTestId('row-appearance'));
    await waitFor(() => expect(screen.getByTestId('screen-appearance')).toBeTruthy());
    expect(screen.getByTestId('push-bar')).toBeTruthy();
    expect(screen.queryByTestId('pane-header')).toBeNull();
  });
});

// iOS wording follows the iPad idiom only; these suites simulate an iPad by window size.
beforeEach(() => (isTabletDevice as jest.Mock).mockReturnValue(true));
afterEach(() => (isTabletDevice as jest.Mock).mockReturnValue(false));
