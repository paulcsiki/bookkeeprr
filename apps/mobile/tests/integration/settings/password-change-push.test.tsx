/**
 * A password change from this phone (or an admin resetting their own
 * password) keeps the phone signed in, but the server removes every push
 * registration of the account, this phone's too. The phone registers again
 * at once instead of waiting for the hourly foreground refresh (R11-1).
 */
import { renderHook, waitFor, act } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { http, HttpResponse } from 'msw';
import { AuthProvider } from '@/auth/AuthContext';
import { useChangePassword } from '@/api/hooks/useAccount';
import { useResetUserPassword } from '@/api/hooks/useResetUserPassword';
import { pushSettings } from '@/lib/pushSettings';
import { startPushLifecycle } from '@/push/pushLifecycle';
import { useConnectivity } from '@/state/connectivityStore';
import { server } from '../../mocks/server';
import { __resetFirebaseMessaging } from '../../mocks/firebase-messaging';

jest.mock('@/auth/token-store', () => ({
  tokenStore: {
    load: jest.fn().mockResolvedValue({
      serverUrl: 'https://srv',
      token: 't',
      refreshToken: 'r',
      expiresAt: '2999-01-01T00:00:00Z',
      certFingerprint: null,
      installId: 'i1',
      userId: 7,
    }),
    save: jest.fn(),
    clear: jest.fn(),
  },
}));

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return (
    <AuthProvider>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </AuthProvider>
  );
}

let posts: number;
let registerStatus: number;
beforeEach(async () => {
  __resetFirebaseMessaging();
  await AsyncStorage.clear();
  useConnectivity.setState({ deviceOnline: true, serverReachable: true });
  posts = 0;
  registerStatus = 201;
  // Opted in and registered minutes ago by this sign-in: throttled.
  await pushSettings.setEnabled(
    true,
    'mock-fcm-token',
    { serverUrl: 'https://srv', userId: 7, installId: 'i1' },
    Date.now() - 5 * 60 * 1000,
  );
  server.use(
    http.post('https://srv/api/mobile/push/register', () => {
      posts += 1;
      return HttpResponse.json({ id: 'x' }, { status: registerStatus });
    }),
    http.post('https://srv/api/auth/change-password', () => HttpResponse.json({ ok: true })),
    http.post('https://srv/api/users/:id/reset-password', () => HttpResponse.json({ ok: true })),
  );
});

async function ready<T>(hook: () => T) {
  const r = await renderHook(hook, { wrapper });
  await act(async () => {
    await Promise.resolve();
  });
  await waitFor(() => expect(r.result.current).not.toBeNull());
  return r.result;
}

async function waitForPosts(n: number) {
  for (let i = 0; i < 100 && posts < n; i++) await new Promise((r) => setTimeout(r, 10));
  expect(posts).toBe(n);
}

function captureForeground(): { fire: (s: string) => void; restore: () => void } {
  const listeners: ((s: string) => void)[] = [];
  const original = AppState.addEventListener;
  (AppState as unknown as { addEventListener: unknown }).addEventListener = (
    _t: string,
    cb: (s: string) => void,
  ) => {
    listeners.push(cb);
    return { remove: () => undefined };
  };
  return {
    fire: (s) => listeners.forEach((cb) => cb(s)),
    restore: () => {
      (AppState as unknown as { addEventListener: unknown }).addEventListener = original;
    },
  };
}

it('a password change registers at once; if that fails, the next foreground registers', async () => {
  const fg = captureForeground();
  try {
    const result = await ready(() => useChangePassword());
    const stop = startPushLifecycle();
    await new Promise((r) => setTimeout(r, 30));
    expect(posts).toBe(0); // launch: throttled, registered minutes ago
    registerStatus = 503; // the immediate register fails
    await result.current.mutateAsync({ currentPassword: 'a', newPassword: 'password-new' });
    await waitForPosts(1);
    registerStatus = 201;
    fg.fire('active'); // the next foreground does not trust the old registration
    await waitForPosts(2);
    fg.fire('active'); // registered now: throttled again
    await new Promise((r) => setTimeout(r, 30));
    expect(posts).toBe(2);
    stop();
  } finally {
    fg.restore();
  }
});

it('a password change that re-registered fine leaves the next foreground throttled', async () => {
  const fg = captureForeground();
  try {
    const result = await ready(() => useChangePassword());
    const stop = startPushLifecycle();
    await result.current.mutateAsync({ currentPassword: 'a', newPassword: 'password-new' });
    await waitForPosts(1);
    fg.fire('active');
    await new Promise((r) => setTimeout(r, 30));
    expect(posts).toBe(1);
    stop();
  } finally {
    fg.restore();
  }
});

it('an admin resetting their own password registers at once; another user does not', async () => {
  const result = await ready(() => useResetUserPassword());
  await result.current.mutateAsync({ id: 9, newPassword: 'password1', mustChangePassword: true });
  await new Promise((r) => setTimeout(r, 30));
  expect(posts).toBe(0);
  await result.current.mutateAsync({ id: 7, newPassword: 'password1', mustChangePassword: false });
  await waitForPosts(1);
});

it('push off: a password change registers nothing', async () => {
  await pushSettings.setEnabled(false);
  const result = await ready(() => useChangePassword());
  await result.current.mutateAsync({ currentPassword: 'a', newPassword: 'password-new' });
  await new Promise((r) => setTimeout(r, 30));
  expect(posts).toBe(0);
});
