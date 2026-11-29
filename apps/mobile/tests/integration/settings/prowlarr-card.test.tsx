/**
 * ProwlarrCard keeps the saved connection after Save and Sync.
 *
 * The GET of the stored config is delayed, as on a real network. Before the
 * fix, Save reseeded the URL field from the stale cache (the old URL) while
 * the refetch was still in flight, and the Save button came back; a second
 * Save then restored the old URL on the server.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { delay, http, HttpResponse } from 'msw';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { ProwlarrCard } from '@/features/settings/indexers/ProwlarrCard';
import { server } from '../../mocks/server';

jest.mock('@/auth/token-store', () => ({
  tokenStore: {
    load: jest.fn().mockResolvedValue({
      serverUrl: 'https://srv',
      token: 't',
      refreshToken: 'r',
      expiresAt: '2999-01-01T00:00:00Z',
      certFingerprint: null,
    }),
    save: jest.fn(),
    clear: jest.fn(),
  },
}));

let stored = { url: 'http://old:9696', apiKey: '****' };
let puts: unknown[] = [];

beforeEach(() => {
  stored = { url: 'http://old:9696', apiKey: '****' };
  puts = [];
  server.use(
    http.get('https://srv/api/settings/prowlarr', async () => {
      await delay(200);
      return HttpResponse.json(stored);
    }),
    http.put('https://srv/api/settings/prowlarr', async ({ request }) => {
      const body = (await request.json()) as { url: string };
      puts.push(body);
      stored = { url: body.url, apiKey: '****' };
      return HttpResponse.json({ ok: true });
    }),
    http.post('https://srv/api/indexers/prowlarr/sync', async ({ request }) => {
      const body = (await request.json()) as { url?: string; apiKey?: string };
      if (body.url && body.apiKey) stored = { url: body.url, apiKey: '****' };
      return HttpResponse.json({ added: 1, updated: 0, disabled: 0 });
    }),
    http.get('https://srv/api/indexers', () => HttpResponse.json({ indexers: [] })),
  );
});

async function mount() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  await render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <ProwlarrCard />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
  await waitFor(() => expect(screen.getByTestId('prowlarr-url').props.value).toBe('http://old:9696'));
}

it('keeps the new URL after Save and hides Save', async () => {
  await mount();
  await act(async () => {
    await fireEvent.changeText(screen.getByTestId('prowlarr-url'), 'http://new:9696');
  });
  await act(async () => {
    await fireEvent.press(screen.getByTestId('prowlarr-save'));
  });
  await waitFor(() => expect(puts).toHaveLength(1));
  // Let the delayed refetch land.
  await act(async () => {
    await new Promise((r) => setTimeout(r, 400));
  });
  expect(screen.getByTestId('prowlarr-url').props.value).toBe('http://new:9696');
  expect(screen.queryByTestId('prowlarr-save')).toBeNull();
});

it('Sync with a typed URL and key refreshes the stored connection', async () => {
  await mount();
  await act(async () => {
    await fireEvent.changeText(screen.getByTestId('prowlarr-url'), 'http://new:9696');
    await fireEvent.press(screen.getByTestId('prowlarr-apikey-replace'));
  });
  await act(async () => {
    await fireEvent.changeText(screen.getByTestId('prowlarr-apikey-input'), 'k3y');
  });
  await act(async () => {
    await fireEvent.press(screen.getByTestId('prowlarr-sync'));
  });
  await waitFor(() => expect(screen.getByTestId('prowlarr-result')).toBeTruthy());
  await act(async () => {
    await new Promise((r) => setTimeout(r, 400));
  });
  expect(screen.getByTestId('prowlarr-url').props.value).toBe('http://new:9696');
  expect(screen.queryByTestId('prowlarr-save')).toBeNull();
});
