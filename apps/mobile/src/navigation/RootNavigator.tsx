import { useEffect } from 'react';
import { Platform, View } from 'react-native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { NavigationContainer, useNavigationContainerRef } from '@react-navigation/native';
import type { LinkingOptions } from '@react-navigation/native';
import type { RootStackParamList } from './types';
import { OnboardingStack } from './OnboardingStack';
import { useAuth } from '@/auth/AuthContext';
import { useTheme, useTokens } from '@/theme/ThemeProvider';
import { navTheme } from './navTheme';
import { AppShell } from '@/components/TabletAppShell';
import { InAppBanner } from '@/push/InAppBanner';
import { RenamePromptHost } from '@/features/library/RenamePromptHost';
import { SideInsetsRoot } from '@/components/SideInsets';
import { ErrorBoundary } from '@/lib/ErrorBoundary';
import SearchScreen from '@/features/search/SearchScreen';

const Stack = createNativeStackNavigator<RootStackParamList>();

const linking: LinkingOptions<RootStackParamList> = {
  prefixes: ['bookkeeprr://'],
  config: {
    screens: {
      // NOTE: the auth callback (bookkeeprr://auth/callback?exchange=…) is
      // intentionally NOT mapped here. AuthHandoff consumes it directly via its
      // own Linking listener; letting React Navigation route it would re-focus
      // AuthHandoff and re-trigger the browser handoff.
      App: {
        screens: {
          Library: {
            screens: {
              SeriesOverview: 'library/series/:seriesId',
            },
          },
        },
      },
    },
  },
};

export function RootNavigator() {
  const { state } = useAuth();
  const t = useTokens();
  const { scheme } = useTheme();
  const navRef = useNavigationContainerRef<RootStackParamList>();

  // When the session ends - a manual sign-out, or a 401 that clears the stored
  // creds via onAuthFail -> signOut - bounce back to onboarding. A 403 is a
  // permission error and never signs out.
  // `initialRouteName` only applies on mount, so without this the app would
  // sit on a now-unauthenticated App screen with every query disabled — i.e.
  // Library spinning forever, never reaching the login flow.
  useEffect(() => {
    if (state.status === 'unauthenticated' && navRef.isReady()) {
      navRef.reset({ index: 0, routes: [{ name: 'Onboarding' }] });
    }
  }, [state.status, navRef]);

  if (state.status === 'loading') return null;
  const initialRoute = state.status === 'authenticated' ? 'App' : 'Onboarding';
  return (
    <ErrorBoundary>
      <NavigationContainer ref={navRef} linking={linking} theme={navTheme(scheme, t)}>
        <View style={{ flex: 1 }}>
          {/* contentStyle: keep the native card themed so transitions never
              reveal the system default (white in light mode) behind screens. */}
          <SideInsetsRoot>
            <Stack.Navigator
              screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.bg } }}
              initialRouteName={initialRoute}
            >
              <Stack.Screen name="Onboarding" component={OnboardingStack} />
              <Stack.Screen name="App" component={AppShell} />
              {/* Global search. iOS: a transparent modal so the glass backdrop
                blurs the screen it was opened from. Android: the M3 search
                view, an opaque screen that fades in. */}
              <Stack.Screen
                name="Search"
                component={SearchScreen}
                options={
                  Platform.OS === 'ios'
                    ? {
                        presentation: 'transparentModal',
                        animation: 'fade',
                        contentStyle: { backgroundColor: 'transparent' },
                      }
                    : { animation: 'fade' }
                }
              />
            </Stack.Navigator>
          </SideInsetsRoot>
          <InAppBanner />
          <RenamePromptHost />
        </View>
      </NavigationContainer>
    </ErrorBoundary>
  );
}
