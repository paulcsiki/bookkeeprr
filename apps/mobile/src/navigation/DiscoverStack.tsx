import { createNativeStackNavigator } from '@react-navigation/native-stack';
import type { DiscoverStackParamList } from './types';
import DiscoverHome from '@/screens/discover/DiscoverHome';
import DiscoverShelf from '@/screens/discover/DiscoverShelf';
import SuwayomiMatch from '@/screens/discover/SuwayomiMatch';
import { useTokens } from '@/theme/ThemeProvider';

const Stack = createNativeStackNavigator<DiscoverStackParamList>();

/**
 * Discover tab: provider shelves per content type, their See all lists and the
 * Suwayomi match step. Search lives in the Search screen.
 */
export function DiscoverStack() {
  const t = useTokens();
  return (
    <Stack.Navigator
      initialRouteName="DiscoverHome"
      screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.bg } }}
    >
      <Stack.Screen name="DiscoverHome" component={DiscoverHome} />
      <Stack.Screen name="DiscoverShelf" component={DiscoverShelf} />
      <Stack.Screen name="SuwayomiMatch" component={SuwayomiMatch} />
    </Stack.Navigator>
  );
}
