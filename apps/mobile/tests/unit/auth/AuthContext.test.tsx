import { act, render, screen, waitFor } from '@testing-library/react-native';
import { Text, Pressable } from 'react-native';
import { AuthProvider, useAuth } from '@/auth/AuthContext';

function Probe() {
  const { state, signOut } = useAuth();
  return (
    <>
      <Text testID="status">{state.status}</Text>
      <Pressable testID="signout" onPress={() => void signOut()}>
        <Text>out</Text>
      </Pressable>
    </>
  );
}

it('starts in loading state then resolves to unauthenticated', async () => {
  await render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  );
  await waitFor(() => expect(screen.getByTestId('status').props.children).toBe('unauthenticated'));
});

it('a saved plain-http server outside the home network is signed out at launch (MP-12)', async () => {
  const { tokenStore } = jest.requireActual(
    '@/auth/token-store',
  ) as typeof import('@/auth/token-store');
  const load = jest.spyOn(tokenStore, 'load').mockResolvedValue({
    serverUrl: 'http://bookkeeprr.example.com',
    token: 't',
    refreshToken: 'r',
    expiresAt: '2999-01-01T00:00:00Z',
    certFingerprint: null,
  });
  const clear = jest.spyOn(tokenStore, 'clear').mockResolvedValue();
  try {
    await render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
    await waitFor(() =>
      expect(screen.getByTestId('status').props.children).toBe('unauthenticated'),
    );
    expect(clear).toHaveBeenCalled();
  } finally {
    load.mockRestore();
    clear.mockRestore();
  }
});

it('a saved home-network http server stays signed in', async () => {
  const { tokenStore } = jest.requireActual(
    '@/auth/token-store',
  ) as typeof import('@/auth/token-store');
  const load = jest.spyOn(tokenStore, 'load').mockResolvedValue({
    serverUrl: 'http://192.168.1.5:8787',
    token: 't',
    refreshToken: 'r',
    expiresAt: '2999-01-01T00:00:00Z',
    certFingerprint: null,
  });
  try {
    await render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('status').props.children).toBe('authenticated'));
  } finally {
    load.mockRestore();
  }
});

describe('launch re-check uses the shared gate (MP3-1, MP3-3, MP3-4)', () => {
  const saved = (serverUrl: string) => ({
    serverUrl,
    token: 't',
    refreshToken: 'r',
    expiresAt: '2999-01-01T00:00:00Z',
    certFingerprint: null,
  });

  async function launchWith(serverUrl: string) {
    const { tokenStore } = jest.requireActual(
      '@/auth/token-store',
    ) as typeof import('@/auth/token-store');
    const load = jest.spyOn(tokenStore, 'load').mockResolvedValue(saved(serverUrl));
    const clear = jest.spyOn(tokenStore, 'clear').mockResolvedValue();
    try {
      await render(
        <AuthProvider>
          <Probe />
        </AuthProvider>,
      );
      await waitFor(() => expect(screen.getByTestId('status').props.children).not.toBe('loading'));
      return {
        status: screen.getByTestId('status').props.children as string,
        cleared: clear.mock.calls.length > 0,
      };
    } finally {
      load.mockRestore();
      clear.mockRestore();
    }
  }

  beforeEach(() => {
    const { useToasts } = jest.requireActual(
      '@/state/toastStore',
    ) as typeof import('@/state/toastStore');
    useToasts.setState({ toasts: [] });
    const { useOnboarding } = jest.requireActual(
      '@/state/onboardingStore',
    ) as typeof import('@/state/onboardingStore');
    useOnboarding.setState({ refusedServerUrl: null });
  });

  it('a saved single-label http server (http://nas:8787) stays signed in', async () => {
    expect(await launchWith('http://nas:8787')).toEqual({
      status: 'authenticated',
      cleared: false,
    });
  });

  it('a saved URL a parser would rewrite (backslash) is signed out', async () => {
    expect(await launchWith('http://evil.example.com\\.local')).toEqual({
      status: 'unauthenticated',
      cleared: true,
    });
  });

  it('a refused server gets a long toast and is remembered for the address screen', async () => {
    await launchWith('http://bookkeeprr.example.com');
    const { useToasts } = jest.requireActual(
      '@/state/toastStore',
    ) as typeof import('@/state/toastStore');
    const { useOnboarding } = jest.requireActual(
      '@/state/onboardingStore',
    ) as typeof import('@/state/onboardingStore');
    const t = useToasts.getState().toasts.at(-1);
    expect(t?.durationMs).toBeGreaterThanOrEqual(8000);
    expect(t?.sub).toContain('plain http');
    expect(useOnboarding.getState().refusedServerUrl).toBe('http://bookkeeprr.example.com');
  });
});

it('any sign-in clears the refused-server prefill (M4-3)', async () => {
  const { tokenStore } = jest.requireActual(
    '@/auth/token-store',
  ) as typeof import('@/auth/token-store');
  const { useOnboarding } = jest.requireActual(
    '@/state/onboardingStore',
  ) as typeof import('@/state/onboardingStore');
  const save = jest.spyOn(tokenStore, 'save').mockResolvedValue();
  useOnboarding.setState({ refusedServerUrl: 'http://bookkeeprr.example.com' });
  let signIn: ReturnType<typeof useAuth>['signIn'] | null = null;
  function Grab() {
    signIn = useAuth().signIn;
    return null;
  }
  try {
    await render(
      <AuthProvider>
        <Grab />
        <Probe />
      </AuthProvider>,
    );
    await waitFor(() =>
      expect(screen.getByTestId('status').props.children).toBe('unauthenticated'),
    );
    // QR pairing and SSO never pass the address screen that used to clear it.
    await act(async () => {
      await signIn!({
        serverUrl: 'https://bk.example.com',
        token: 't',
        refreshToken: 'r',
        expiresAt: '2999-01-01T00:00:00Z',
        certFingerprint: null,
      });
    });
    expect(useOnboarding.getState().refusedServerUrl).toBeNull();
  } finally {
    save.mockRestore();
  }
});
