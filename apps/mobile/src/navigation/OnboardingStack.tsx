import { createNativeStackNavigator } from '@react-navigation/native-stack';
import type { OnboardingStackParamList } from './types';
import Welcome from '@/screens/onboarding/Welcome';
import Scanner from '@/screens/onboarding/Scanner';
import ServerUrl from '@/screens/onboarding/ServerUrl';
import TrustCert from '@/screens/onboarding/TrustCert';
import NotSetUp from '@/screens/onboarding/NotSetUp';
import Setup from '@/screens/onboarding/Setup';
import SignIn from '@/screens/onboarding/SignIn';
import Connected from '@/screens/onboarding/Connected';
import { useOnb } from '@/screens/onboarding/tabletUi';
import { FoldTransition } from '@/responsive/FoldTransition';

const Stack = createNativeStackNavigator<OnboardingStackParamList>();

export function OnboardingStack() {
  // Android tablet: the certificate review is a centred dialog over the flow.
  const { m3 } = useOnb();
  return (
    <FoldTransition testID="onb-fold-transition">
      <Stack.Navigator screenOptions={{ headerShown: false, animation: 'slide_from_right' }}>
        <Stack.Screen name="Welcome" component={Welcome} />
        <Stack.Screen name="Scanner" component={Scanner} options={{ animation: 'fade' }} />
        <Stack.Screen name="ServerUrl" component={ServerUrl} />
        <Stack.Screen
          name="TrustCert"
          component={TrustCert}
          options={
            m3 ? { presentation: 'transparentModal', animation: 'fade' } : { presentation: 'modal' }
          }
        />
        <Stack.Screen name="NotSetUp" component={NotSetUp} />
        <Stack.Screen name="Setup" component={Setup} />
        <Stack.Screen name="SignIn" component={SignIn} />
        <Stack.Screen
          name="Connected"
          component={Connected}
          options={{ gestureEnabled: false, animation: 'fade' }}
        />
      </Stack.Navigator>
    </FoldTransition>
  );
}
