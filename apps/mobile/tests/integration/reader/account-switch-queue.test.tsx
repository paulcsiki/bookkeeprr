// Account switch on one server: after A's session expires (401) and B signs
// in, A's queued progress must never be sent with B's token. Real useMe, real
// flusher, MSW answering /api/mobile/me per token.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Pressable, Text } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { http, HttpResponse } from 'msw';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from '@/auth/AuthContext';
import { createApiClient } from '@/api/client';
import { ProgressQueueFlusher } from '@/features/reader/ProgressQueueFlusher';
import { useMe } from '@/api/hooks/useMe';
import { enqueueProgress, loadQueue } from '@/features/reader/lib/offline-queue';
import { server } from '../../mocks/server';

const BASE = 'https://srv';
const credsFor = (token: string) => ({
  serverUrl: BASE,
  token,
  refreshToken: 'r',
  expiresAt: '2999-01-01T00:00:00Z',
  certFingerprint: null,
});

jest.mock('@/auth/token-store', () => ({
  tokenStore: {
    load: jest.fn().mockResolvedValue({
      serverUrl: 'https://srv',
      token: 'tA',
      refreshToken: 'r',
      expiresAt: '2999-01-01T00:00:00Z',
      certFingerprint: null,
    }),
    save: jest.fn().mockResolvedValue(undefined),
    clear: jest.fn().mockResolvedValue(undefined),
  },
}));

const puts: Array<{ token: string; position: number }> = [];

function Probe() {
  const { state, signIn, signOut } = useAuth();
  const me = useMe();
  return (
    <>
      <Text testID="me">{me.data ? String(me.data.id) : '-'}</Text>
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
      <Pressable testID="sign-in-b" onPress={() => void signIn(credsFor('tB'))}>
        <Text>b</Text>
      </Pressable>
    </>
  );
}

beforeEach(async () => {
  await AsyncStorage.clear();
  puts.length = 0;
  server.use(
    http.get(`${BASE}/api/mobile/me`, ({ request }) => {
      const tok = request.headers.get('authorization')?.replace('Bearer ', '');
      const id = tok === 'tA' ? 1 : 2;
      return HttpResponse.json({
        id,
        username: `u${id}`,
        email: null,
        displayName: null,
        role: 'user',
      });
    }),
    http.get(`${BASE}/api/expired`, () => new HttpResponse(null, { status: 401 })),
    http.put(`${BASE}/api/reader/progress/:key`, async ({ request }) => {
      const tok = request.headers.get('authorization')?.replace('Bearer ', '') ?? '';
      const b = (await request.json()) as { position: number };
      puts.push({ token: tok, position: b.position });
      return HttpResponse.json({ ok: true });
    }),
  );
});

it("never sends A's queued progress with B's token after a 401 and B's sign-in", async () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  await render(
    <AuthProvider onSessionChange={() => qc.clear()}>
      <QueryClientProvider client={qc}>
        <Probe />
        <ProgressQueueFlusher />
      </QueryClientProvider>
    </AuthProvider>,
  );
  // A is signed in and known.
  await waitFor(() => expect(screen.getByTestId('me')).toHaveTextContent('1'));

  // A's session expires; A had progress queued offline.
  await fireEvent.press(screen.getByTestId('expire'));
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
  await enqueueProgress({
    serverUrl: BASE,
    userId: 1,
    readableKey: 'page:file:42',
    body: {
      position: 0.7,
      locator: { page: 70 },
      seriesId: 7,
      volumeId: 3,
      libraryFileId: 42,
      contentType: 'manga',
    },
    at: Date.now() - 1_000,
  });

  // B signs in on the same server.
  await fireEvent.press(screen.getByTestId('sign-in-b'));
  await waitFor(() => expect(screen.getByTestId('me')).toHaveTextContent('2'));
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50));
  });

  expect(puts.filter((p) => p.token === 'tB')).toEqual([]);
  expect(await loadQueue()).toHaveLength(1);
});
