// Queued offline progress belongs to the account that made it: an explicit
// sign-out drops it, a session expiry (401) keeps it for the same user.
import { act, render, screen, waitFor, fireEvent } from '@testing-library/react-native';
import { Text, Pressable } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { http, HttpResponse } from 'msw';
import { AuthProvider, useAuth } from '@/auth/AuthContext';
import { createApiClient } from '@/api/client';
import { enqueueProgress, loadQueue } from '@/features/reader/lib/offline-queue';
import { server } from '../../mocks/server';
import { useProfile } from '@/state/profileStore';
import { isLiveSession } from '@/auth/live-session';

jest.mock('@/auth/token-store', () => ({
  tokenStore: {
    load: jest.fn().mockResolvedValue({
      serverUrl: 'https://srv',
      token: 't',
      refreshToken: 'r',
      expiresAt: '2999-01-01T00:00:00Z',
      certFingerprint: null,
      userId: 1,
    }),
    save: jest.fn(),
    clear: jest.fn().mockResolvedValue(undefined),
  },
}));

let mockRemember: ((token: string, id: number) => Promise<void>) | null = null;

function Probe() {
  const { state, signOut, signIn, rememberUserId } = useAuth();
  // Keep the first render's function: a /me that started before sign-out
  // resolves later with that (stale) closure.
  if (mockRemember === null && state.status === 'authenticated') mockRemember = rememberUserId;
  return (
    <>
      <Text testID="status">{state.status}</Text>
      <Pressable testID="signout" onPress={() => void signOut()}>
        <Text>out</Text>
      </Pressable>
      <Pressable
        testID="signin-b"
        onPress={() =>
          void signIn({
            serverUrl: 'https://srv',
            token: 'tB',
            refreshToken: 'r',
            expiresAt: '2999-01-01T00:00:00Z',
            certFingerprint: null,
          }).catch(() => undefined)
        }
      >
        <Text>in</Text>
      </Pressable>
      <Pressable
        testID="expire"
        onPress={() => {
          if (state.status !== 'authenticated') return;
          const client = createApiClient(state.creds, { onAuthFail: () => void signOut() });
          void client.get('/api/expired').catch(() => undefined);
        }}
      >
        <Text>expire</Text>
      </Pressable>
    </>
  );
}

// Recent: queued writes older than 30 days are expired.
const RECENT = Date.now() - 60_000;

const entry = {
  serverUrl: 'https://srv',
  userId: 1,
  readableKey: 'page:file:1',
  body: {
    position: 0.4,
    locator: { page: 4 },
    seriesId: 1,
    volumeId: 1,
    libraryFileId: 1,
    contentType: 'manga' as const,
  },
  at: RECENT,
};

beforeEach(async () => {
  await AsyncStorage.clear();
});

async function mount() {
  await render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  );
  await waitFor(() => expect(screen.getByTestId('status').props.children).toBe('authenticated'));
}

it("an explicit sign-out clears that account's queued progress only", async () => {
  const otherAccount = { ...entry, userId: 2 };
  await enqueueProgress(entry);
  await enqueueProgress(otherAccount);
  await mount();
  await fireEvent.press(screen.getByTestId('signout'));
  await waitFor(() => expect(screen.getByTestId('status').props.children).toBe('unauthenticated'));
  await waitFor(async () => expect(await loadQueue()).toEqual([otherAccount]));
});

it('a 401 sign-out drops writes queued before the account was known', async () => {
  server.use(http.get('https://srv/api/expired', () => new HttpResponse(null, { status: 401 })));
  const untagged = { ...entry, userId: null, readableKey: 'page:file:2' };
  await enqueueProgress(entry);
  await enqueueProgress(untagged);
  await mount();
  await fireEvent.press(screen.getByTestId('expire'));
  await waitFor(() => expect(screen.getByTestId('status').props.children).toBe('unauthenticated'));
  await waitFor(async () => expect(await loadQueue()).toEqual([entry]));
});

it('a session expiry (401) keeps it for when the same user signs back in', async () => {
  server.use(http.get('https://srv/api/expired', () => new HttpResponse(null, { status: 401 })));
  await enqueueProgress(entry);
  await mount();
  await fireEvent.press(screen.getByTestId('expire'));
  await waitFor(() => expect(screen.getByTestId('status').props.children).toBe('unauthenticated'));
  expect(await loadQueue()).toEqual([entry]);
});

it('a /me answering after sign-out does not write the old credentials back', async () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { tokenStore } = require('@/auth/token-store') as { tokenStore: { save: jest.Mock } };
  mockRemember = null;
  await mount();
  await fireEvent.press(screen.getByTestId('signout'));
  await waitFor(() => expect(screen.getByTestId('status').props.children).toBe('unauthenticated'));
  tokenStore.save.mockClear();
  await mockRemember!('t', 5);
  expect(tokenStore.save).not.toHaveBeenCalled();
  expect(screen.getByTestId('status').props.children).toBe('unauthenticated');
});

it("an explicit sign-out also drops that server's writes queued before the account was known", async () => {
  const untagged = { ...entry, userId: null, readableKey: 'page:file:3' };
  const otherServerUntagged = { ...untagged, serverUrl: 'https://other' };
  await enqueueProgress(untagged);
  await enqueueProgress(otherServerUntagged);
  await mount();
  await fireEvent.press(screen.getByTestId('signout'));
  await waitFor(() => expect(screen.getByTestId('status').props.children).toBe('unauthenticated'));
  await waitFor(async () => expect(await loadQueue()).toEqual([otherServerUntagged]));
});

const identityA = {
  id: 1,
  username: 'a',
  displayName: 'Alice',
  email: 'a@example.com',
  avatarUrl: null,
};

it("signing out forgets the account's cached profile (name, avatar, id)", async () => {
  await mount();
  useProfile.getState().setIdentity(identityA, Date.now());
  useProfile.getState().setAvatar('profile/avatar-a.img');
  await fireEvent.press(screen.getByTestId('signout'));
  await waitFor(() => expect(screen.getByTestId('status').props.children).toBe('unauthenticated'));
  expect(useProfile.getState()).toMatchObject({
    id: null,
    displayName: null,
    avatarLocalPath: null,
  });
});

it("signing in as someone else never shows the previous account's profile", async () => {
  await mount();
  useProfile.getState().setIdentity(identityA, Date.now());
  await fireEvent.press(screen.getByTestId('signin-b'));
  await waitFor(() => expect(useProfile.getState().id).toBeNull());
  expect(useProfile.getState().displayName).toBeNull();
});

it("a late /me from the old session can't touch the new account's credentials", async () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { tokenStore } = require('@/auth/token-store') as {
    tokenStore: { save: jest.Mock; clear: jest.Mock };
  };
  mockRemember = null;
  await mount();
  const oldRemember = mockRemember!;
  let release!: () => void;
  tokenStore.save.mockImplementationOnce(
    () => new Promise<void>((r) => (release = r)), // B's save is slow
  );
  tokenStore.save.mockClear();
  tokenStore.clear.mockClear();
  await fireEvent.press(screen.getByTestId('signin-b'));
  // A's /me answers while B's credentials are being saved.
  await oldRemember('t', 5);
  release();
  await waitFor(() => expect(screen.getByTestId('status').props.children).toBe('authenticated'));
  const savedTokens = tokenStore.save.mock.calls.map((c) => (c[0] as { token: string }).token);
  expect(savedTokens).not.toContain('t');
  expect(tokenStore.clear).not.toHaveBeenCalled();
});

it('a sign-in whose credentials fail to save leaves the previous session live', async () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { tokenStore } = require('@/auth/token-store') as { tokenStore: { save: jest.Mock } };
  await mount();
  tokenStore.save.mockRejectedValueOnce(new Error('keychain locked'));
  await fireEvent.press(screen.getByTestId('signin-b'));
  await act(async () => {
    await Promise.resolve();
  });
  expect(isLiveSession({ serverUrl: 'https://srv', token: 't' })).toBe(true);
  expect(isLiveSession({ serverUrl: 'https://srv', token: 'tB' })).toBe(false);
  expect(screen.getByTestId('status').props.children).toBe('authenticated');
});
