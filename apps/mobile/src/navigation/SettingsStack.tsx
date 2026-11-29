import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useTokens } from '@/theme/ThemeProvider';
import type { SettingsStackParamList } from './types';
import SettingsHome from '@/screens/settings/SettingsHome';
import { SETTINGS_PAGES } from '@/features/settings/settingsPages';
import { asSettingsRoute } from '@/features/settings/tablet/paneRoutes';

const Stack = createNativeStackNavigator<SettingsStackParamList>();

/** Pages the two-pane Settings split shows inside its pane (Downloads stays a full-screen route). */
const ROUTES = SETTINGS_PAGES.map(
  ([name, Page]) => [name, name === 'Downloads' ? Page : asSettingsRoute(name, Page)] as const,
);

export function SettingsStack() {
  const t = useTokens();
  return (
    // `contentStyle` themes the native card behind every screen — without it,
    // the swipe-back gesture reveals the system default (white in light mode)
    // as a page-sized border behind the outgoing card. Same fix as
    // LibraryStack/HomeStack.
    <Stack.Navigator
      initialRouteName="SettingsHome"
      screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.bg } }}
    >
      <Stack.Screen name="SettingsHome" component={SettingsHome} />
      {ROUTES.map(([name, Page]) => (
        <Stack.Screen key={name} name={name} component={Page} />
      ))}
    </Stack.Navigator>
  );
}
