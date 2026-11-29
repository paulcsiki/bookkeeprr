/**
 * Foldable Settings: the cover screen (390 x 844, `phone` class) shows the hub
 * list and pushes pages; the inner screen (`foldable-unfolded`) shows the list
 * and the page split at the fold. A fold or unfold keeps the open page and
 * never remounts the Settings stack. Runs the real Settings stack.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { useEffect } from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { useConnectivity } from '@/state/connectivityStore';
import { SettingsStack } from '@/navigation/SettingsStack';

// The global setup stubs react-navigation; this suite drives the real stack.
jest.mock('@react-navigation/native', () => jest.requireActual('@react-navigation/native'));

const mockWin = { width: 390, height: 844 };
// A subscribable stand-in for the window size: resizing re-renders every consumer
// the way the OS does on a fold, without re-rendering the tree from the top.
const mockWinListeners = new Set<() => void>();
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { useEffect: useEff, useReducer } = require('react');
  /* eslint-enable @typescript-eslint/no-require-imports */
  return {
    __esModule: true,
    default: () => {
      const [, force] = useReducer((n: number) => n + 1, 0);
      useEff(() => {
        mockWinListeners.add(force as () => void);
        return () => {
          mockWinListeners.delete(force as () => void);
        };
      }, []);
      return { ...mockWin };
    },
  };
});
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

const COVER = { width: 390, height: 844 };
const INNER = { width: 832, height: 880 };

const mounts = { stack: 0, stackUnmounts: 0 };
function Counted() {
  useEffect(() => {
    mounts.stack += 1;
    return () => {
      mounts.stackUnmounts += 1;
    };
  }, []);
  return <SettingsStack />;
}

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
                <Root.Screen name="Settings" component={Counted} />
              </Root.Navigator>
            </NavigationContainer>
          </QueryClientProvider>
        </AuthProvider>
      </ThemeProvider>,
    );
  });
}

/** Folds / unfolds: the OS resizes the window and every `useWindowDimensions` consumer re-renders. */
async function resizeTo(size: { width: number; height: number }) {
  mockWin.width = size.width;
  mockWin.height = size.height;
  await act(async () => {
    mockWinListeners.forEach((f) => f());
    await new Promise((r) => setTimeout(r, 0));
  });
}

beforeEach(() => {
  mockWin.width = COVER.width;
  mockWin.height = COVER.height;
  mounts.stack = 0;
  mounts.stackUnmounts = 0;
  useConnectivity.setState({ deviceOnline: true, serverReachable: true });
});

describe('folded (cover screen, phone layout)', () => {
  it('shows the hub list and pushes a page with the push bar and a back button', async () => {
    await mount();
    await waitFor(() => expect(screen.getByTestId('row-appearance')).toBeTruthy());
    expect(screen.queryByTestId('settings-split')).toBeNull();
    await fireEvent.press(screen.getByTestId('row-appearance'));
    await waitFor(() => expect(screen.getByTestId('screen-appearance')).toBeTruthy());
    expect(screen.getByTestId('push-bar')).toBeTruthy();
    expect(screen.queryByTestId('pane-header')).toBeNull();
  });
});

describe('unfolded (inner screen, split at the fold)', () => {
  beforeEach(() => {
    mockWin.width = INNER.width;
    mockWin.height = INNER.height;
  });

  it('splits the list and the page 50 / 50 (no fixed list width) and opens on Account', async () => {
    await mount();
    await waitFor(() => expect(screen.getByTestId('settings-split')).toBeTruthy());
    const left = StyleSheet.flatten(screen.getByTestId('settings-split-left').props.style);
    const right = StyleSheet.flatten(screen.getByTestId('settings-split-right').props.style);
    expect(left.width).toBeUndefined();
    expect(left.flex).toBe(1);
    expect(right.flex).toBe(1);
    await waitFor(() => expect(screen.getByTestId('screen-mob-account')).toBeTruthy());
    expect(screen.getByTestId('pane-header-title').props.children).toBe('Account');
  });

  it('says "this iPhone" / "this phone" for the device group', async () => {
    await mount();
    await waitFor(() => expect(screen.getByTestId('settings-split')).toBeTruthy());
    expect(screen.getByText(/^On this (iPhone|phone)$/i)).toBeTruthy();
    expect(screen.queryByText(/iPad|tablet/i)).toBeNull();
  });
});

describe('fold and unfold', () => {
  it('does not remount the Settings stack across fold -> unfold -> fold', async () => {
    await mount();
    await waitFor(() => expect(screen.getByTestId('row-appearance')).toBeTruthy());
    await resizeTo(INNER);
    await waitFor(() => expect(screen.getByTestId('settings-split')).toBeTruthy());
    await resizeTo(COVER);
    await waitFor(() => expect(screen.getByTestId('row-appearance')).toBeTruthy());
    expect(mounts.stack).toBe(1);
    expect(mounts.stackUnmounts).toBe(0);
  });

  it('folded -> unfolded: the pushed page becomes the pane page and its row is marked', async () => {
    await mount();
    await waitFor(() => expect(screen.getByTestId('row-appearance')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('row-appearance'));
    await waitFor(() => expect(screen.getByTestId('screen-appearance')).toBeTruthy());
    await resizeTo(INNER);
    await waitFor(() => expect(screen.getByTestId('settings-split')).toBeTruthy());
    await waitFor(() =>
      expect(screen.getByTestId('pane-header-title').props.children).toBe('Appearance'),
    );
    expect(screen.getByTestId('set-nav-appearance').props.accessibilityState.selected).toBe(true);
    expect(mounts.stackUnmounts).toBe(0);
  });

  it('unfolded -> folded: the page picked in the pane is pushed, back returns to the list', async () => {
    mockWin.width = INNER.width;
    mockWin.height = INNER.height;
    await mount();
    await waitFor(() => expect(screen.getByTestId('set-nav-users')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('set-nav-users'));
    await waitFor(() => expect(screen.getByTestId('screen-users')).toBeTruthy());
    await resizeTo(COVER);
    await waitFor(() => expect(screen.getByTestId('screen-users')).toBeTruthy());
    expect(screen.queryByTestId('settings-split')).toBeNull();
    expect(screen.getByTestId('push-bar')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('back-button'));
    await waitFor(() => expect(screen.getByTestId('row-users')).toBeTruthy());
    expect(mounts.stackUnmounts).toBe(0);
    // Back on the list, an unfold does not resurrect the page that was left.
    await resizeTo(INNER);
    await waitFor(() => expect(screen.getByTestId('screen-mob-account')).toBeTruthy());
    expect(screen.getByTestId('pane-header-title').props.children).toBe('Account');
  });

  it('unfolded -> folded with a page pushed inside the pane keeps the back chain', async () => {
    mockWin.width = INNER.width;
    mockWin.height = INNER.height;
    await mount();
    await waitFor(() => expect(screen.getByTestId('set-nav-users')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('set-nav-users'));
    await waitFor(() => expect(screen.getByTestId('btn-add-user')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('btn-add-user'));
    await waitFor(() => expect(screen.getByTestId('screen-create-user')).toBeTruthy());
    await resizeTo(COVER);
    await waitFor(() => expect(screen.getByTestId('screen-create-user')).toBeTruthy());
    expect(screen.queryByTestId('settings-split')).toBeNull();
    await fireEvent.press(screen.getByTestId('back-button'));
    await waitFor(() => expect(screen.getByTestId('screen-users')).toBeTruthy());
  });

  it('unfolded with nothing picked -> folded shows the list, not the default Account page', async () => {
    mockWin.width = INNER.width;
    mockWin.height = INNER.height;
    await mount();
    await waitFor(() => expect(screen.getByTestId('screen-mob-account')).toBeTruthy());
    await resizeTo(COVER);
    await waitFor(() => expect(screen.getByTestId('row-appearance')).toBeTruthy());
    expect(screen.queryByTestId('screen-mob-account')).toBeNull();
  });

  it('a stack of two pages on the cover screen unfolds onto the page on top, with Back to the page below', async () => {
    await mount({
      routes: [
        {
          name: 'Settings',
          state: {
            index: 2,
            routes: [{ name: 'SettingsHome' }, { name: 'Users' }, { name: 'CreateUser' }],
          },
        },
      ],
    });
    await waitFor(() => expect(screen.getByTestId('screen-create-user')).toBeTruthy());
    await resizeTo(INNER);
    await waitFor(() => expect(screen.getByTestId('settings-split')).toBeTruthy());
    await waitFor(() =>
      expect(screen.getByTestId('pane-header-title').props.children).toBe('Add user'),
    );
    expect(screen.getByTestId('set-nav-users').props.accessibilityState.selected).toBe(true);
    // The pane keeps the chain: Back returns to Users instead of stopping at Add user.
    await fireEvent.press(screen.getByTestId('back-button'));
    await waitFor(() => expect(screen.getByTestId('screen-users')).toBeTruthy());
  });
});
