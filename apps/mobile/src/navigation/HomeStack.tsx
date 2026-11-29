import { createNativeStackNavigator } from '@react-navigation/native-stack';
import type { HomeStackParamList } from './types';
import HomeDashboard from '@/screens/HomeDashboard';
import Activity from '@/screens/Activity';
import CalendarScreen from '@/screens/calendar/CalendarScreen';
import Reader from '@/screens/reader/Reader';
import UserProfile from '@/screens/profile/UserProfile';
import { useTokens } from '@/theme/ThemeProvider';

const Stack = createNativeStackNavigator<HomeStackParamList>();

/**
 * Home tab stack: the dashboard plus the screens its header and widgets push
 * (Activity from the header's Activity button, the release calendar, member
 * profiles, the reader for Continue Reading cards).
 */
export function HomeStack() {
  const t = useTokens();
  return (
    <Stack.Navigator
      initialRouteName="Dashboard"
      screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.bg } }}
    >
      <Stack.Screen name="Dashboard" component={HomeDashboard} />
      <Stack.Screen name="Activity" component={Activity} />
      <Stack.Screen name="Calendar" component={CalendarScreen} />
      <Stack.Screen name="UserProfile" component={UserProfile} />
      <Stack.Screen
        name="Reader"
        component={Reader}
        options={{ presentation: 'fullScreenModal', headerShown: false }}
      />
    </Stack.Navigator>
  );
}
