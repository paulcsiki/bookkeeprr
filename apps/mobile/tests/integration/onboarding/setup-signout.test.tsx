// The global safe-area mock lacks the contexts the real native-stack reads
// (same stand-in as tests/integration/navigation/cross-tab-back.test.tsx).
jest.mock('react-native-safe-area-context', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react');
  const INSETS = { top: 0, right: 0, bottom: 0, left: 0 };
  const FRAME = { x: 0, y: 0, width: 375, height: 812 };
  const SafeAreaInsetsContext = React.createContext(INSETS);
  const SafeAreaFrameContext = React.createContext(FRAME);
  return {
    useSafeAreaInsets: () => INSETS,
    useSafeAreaFrame: () => FRAME,
    SafeAreaInsetsContext,
    SafeAreaFrameContext,
    SafeAreaProvider: ({ children }: { children: unknown }) =>
      React.createElement(React.Fragment, null, children),
    SafeAreaConsumer: SafeAreaInsetsContext.Consumer,
    SafeAreaView: ({ children }: { children: unknown }) =>
      React.createElement(React.Fragment, null, children),
    initialWindowMetrics: { insets: INSETS, frame: FRAME },
  };
});

// The real navigation hooks: tests/setup.ts mocks useNavigation globally.
jest.mock('@react-navigation/native', () => jest.requireActual('@react-navigation/native'));

import { useEffect, useRef } from 'react';
import { Text } from 'react-native';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NavigationContainer, useNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { http, HttpResponse } from 'msw';
import Setup from '@/screens/onboarding/Setup';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider, useAuth, type AuthState } from '@/auth/AuthContext';
import { useOnboarding } from '@/state/onboardingStore';
import { server } from '../../mocks/server';

// Real navigators: a 401 mid-wizard signs out, and the root resets to
// onboarding (the same reset RootNavigator does). Setup's back handling must
// let that reset through instead of turning it into "back one step" and
// leaving a signed-out user on Setup.

let authState: AuthState = { status: 'loading' };
function AuthProbe() {
  authState = useAuth().state;
  return null;
}

function Start() {
  return <Text testID="screen-start">Start</Text>;
}

const Onb = createNativeStackNavigator();
function OnboardingStack() {
  return (
    <Onb.Navigator screenOptions={{ headerShown: false }}>
      <Onb.Screen name="Start" component={Start} />
      <Onb.Screen name="Setup" component={Setup} />
    </Onb.Navigator>
  );
}

const Root = createNativeStackNavigator();
function Harness() {
  const { state } = useAuth();
  const navRef = useNavigationContainerRef();
  // Mirrors RootNavigator: the session ended, bounce back to onboarding. (Only
  // once signed in here, so the wizard this test opens on isn't reset at mount.)
  const wasSignedIn = useRef(false);
  if (state.status === 'authenticated') wasSignedIn.current = true;
  useEffect(() => {
    if (state.status === 'unauthenticated' && wasSignedIn.current && navRef.isReady()) {
      navRef.reset({ index: 0, routes: [{ name: 'Onboarding' }] });
    }
  }, [state.status, navRef]);
  if (state.status === 'loading') return null;
  return (
    // Opened on Setup, with the onboarding start beneath it.
    <NavigationContainer
      ref={navRef}
      initialState={{
        index: 0,
        routes: [
          {
            name: 'Onboarding',
            state: { index: 1, routes: [{ name: 'Start' }, { name: 'Setup' }] },
          },
        ],
      }}
    >
      <Root.Navigator screenOptions={{ headerShown: false }}>
        <Root.Screen name="Onboarding" component={OnboardingStack} />
      </Root.Navigator>
    </NavigationContainer>
  );
}

beforeEach(() => {
  authState = { status: 'loading' };
  useOnboarding.getState().reset();
  useOnboarding.getState().setServerUrl('https://srv-new');
});

it('a 401 mid-wizard lands back on the start of onboarding, signed out', async () => {
  // The account step works; the next authenticated call finds the token gone.
  server.use(
    http.get('https://srv-new/api/first-run/check-paths', () =>
      HttpResponse.json({ message: 'Unauthorized' }, { status: 401 }),
    ),
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <AuthProvider>
          <AuthProbe />
          <Harness />
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
  await fireEvent.changeText(await screen.findByTestId('input-setup-email'), 'owner@example.com');
  await fireEvent.changeText(screen.getByTestId('input-setup-password'), 'Correct-horse1');
  await fireEvent.changeText(screen.getByTestId('input-setup-confirm'), 'Correct-horse1');
  await waitFor(() =>
    expect(screen.getByTestId('btn-setup-continue').props.accessibilityState?.disabled).toBeFalsy(),
  );
  await fireEvent.press(screen.getByTestId('btn-setup-continue'));

  await waitFor(() => expect(authState.status).toBe('unauthenticated'));
  await waitFor(() => expect(screen.queryByTestId(/^screen-setup-/)).toBeNull());
  expect(screen.getByTestId('screen-start')).toBeTruthy();
});
