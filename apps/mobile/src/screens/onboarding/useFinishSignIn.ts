import { useCallback } from 'react';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAuth } from '@/auth/AuthContext';
import type { Credentials } from '@/auth/token-store';
import { rememberServer } from '@/lib/recent-urls';
import { useOnboarding } from '@/state/onboardingStore';
import type { OnboardingStackParamList } from '@/navigation/types';

type Via = 'qr' | 'password' | 'sso' | 'setup';

/**
 * Store the credentials (Keychain / Keystore via AuthContext), remember the
 * server for the "Recent servers" list, and show Connected. `goNext: false`
 * keeps the current screen (first-run setup continues after the account step).
 */
export function useFinishSignIn() {
  const navigation = useNavigation<NativeStackNavigationProp<OnboardingStackParamList>>();
  const { signIn } = useAuth();
  const setSignedIn = useOnboarding((s) => s.setSignedIn);
  return useCallback(
    async (
      creds: Credentials,
      via: Via,
      account: string | null,
      opts: { goNext?: boolean } = {},
    ): Promise<void> => {
      await signIn(creds);
      setSignedIn(via, account);
      await rememberServer(creds.serverUrl, account ?? undefined).catch(() => undefined);
      if (opts.goNext !== false) navigation.replace('Connected');
    },
    [navigation, signIn, setSignedIn],
  );
}
