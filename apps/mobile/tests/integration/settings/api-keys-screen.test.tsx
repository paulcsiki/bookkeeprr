import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Clipboard } from 'react-native';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import { MyApiKeys } from '@/screens/settings/MyApiKeys';
import { useConnectivity } from '@/state/connectivityStore';
import { useToasts } from '@/state/toastStore';
import { MOCK_CREDS, mountSettingsScreen } from './helpers/mount';

jest.mock('@/auth/token-store', () => ({
  tokenStore: {
    load: jest.fn().mockResolvedValue(jest.requireActual('./helpers/mount').MOCK_CREDS),
    save: jest.fn(),
    clear: jest.fn().mockResolvedValue(undefined),
  },
}));
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({ goBack: jest.fn(), navigate: jest.fn() }),
}));

const KEYS = [
  {
    id: 1,
    name: 'Home Assistant',
    keyPrefix: 'bkr_7Hq2',
    createdAt: new Date().toISOString(),
    lastUsedAt: null,
  },
  {
    id: 2,
    name: 'Backup script',
    keyPrefix: 'bkr_Zp91',
    createdAt: new Date().toISOString(),
    lastUsedAt: new Date(Date.now() - 4 * 60_000).toISOString(),
  },
];

function keys(list = KEYS) {
  server.use(http.get('https://srv/api/auth/me/api-keys', () => HttpResponse.json({ keys: list })));
}

beforeEach(() => {
  expect(MOCK_CREDS.serverUrl).toBe('https://srv');
  useToasts.setState({ toasts: [] });
  useConnectivity.setState({ deviceOnline: true, serverReachable: true });
});

it('lists keys with their prefix and last use', async () => {
  keys();
  await mountSettingsScreen(<MyApiKeys />);
  await waitFor(() => expect(screen.getByText('Home Assistant')).toBeTruthy());
  expect(screen.getByText('bkr_7Hq2•••• · Never used')).toBeTruthy();
  expect(screen.getByText('bkr_Zp91•••• · Used 4m ago')).toBeTruthy();
});

it('shows an empty note without keys', async () => {
  keys([]);
  await mountSettingsScreen(<MyApiKeys />);
  await waitFor(() => expect(screen.getByTestId('api-keys-empty')).toBeTruthy());
});

it('creating a key sends the name, reveals the key once and can copy it', async () => {
  keys([]);
  let body: unknown = null;
  server.use(
    http.post('https://srv/api/auth/me/api-keys', async ({ request }) => {
      body = await request.json();
      return HttpResponse.json(
        { id: 3, name: 'CLI', keyPrefix: 'bkr_abcd', plaintext: 'bkr_abcd1234secret' },
        { status: 201 },
      );
    }),
  );
  const copy = jest.spyOn(Clipboard, 'setString').mockImplementation(() => undefined);
  await mountSettingsScreen(<MyApiKeys />);
  await waitFor(() => expect(screen.getByTestId('btn-new-api-key')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('btn-new-api-key'));
  expect(screen.getByTestId('btn-create-api-key').props.accessibilityState.disabled).toBe(true);
  await fireEvent.changeText(screen.getByTestId('api-key-name'), ' CLI ');
  await fireEvent.press(screen.getByTestId('btn-create-api-key'));
  await waitFor(() => expect(body).toEqual({ name: 'CLI' }));
  await waitFor(() => expect(screen.getByText('bkr_abcd1234secret')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('api-key-reveal-value-copy'));
  expect(copy).toHaveBeenCalledWith('bkr_abcd1234secret');
  copy.mockRestore();
});

it('revoking asks first, then deletes and says so', async () => {
  keys();
  let deleted: string | null = null;
  server.use(
    http.delete('https://srv/api/auth/me/api-keys/:id', ({ params }) => {
      deleted = String(params.id);
      return HttpResponse.json({ ok: true });
    }),
  );
  await mountSettingsScreen(<MyApiKeys />);
  await waitFor(() => expect(screen.getByTestId('btn-revoke-key-2')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('btn-revoke-key-2'));
  expect(deleted).toBeNull();
  expect(screen.getByText('Revoke Backup script?')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('btn-revoke-key-confirm'));
  await waitFor(() => expect(deleted).toBe('2'));
  await waitFor(() =>
    expect(useToasts.getState().toasts.map((x) => x.message)).toContain('Key revoked'),
  );
});

it('a refused create keeps the sheet open with the server message', async () => {
  keys([]);
  server.use(
    http.post('https://srv/api/auth/me/api-keys', () =>
      HttpResponse.json({ message: 'name is required (1-100 chars)' }, { status: 400 }),
    ),
  );
  await mountSettingsScreen(<MyApiKeys />);
  await waitFor(() => expect(screen.getByTestId('btn-new-api-key')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('btn-new-api-key'));
  await fireEvent.changeText(screen.getByTestId('api-key-name'), 'x');
  await fireEvent.press(screen.getByTestId('btn-create-api-key'));
  await waitFor(() => expect(screen.getByTestId('api-key-name-error')).toBeTruthy());
});

it('offline with nothing loaded shows the offline state and blocks creating', async () => {
  // Answered so the screen's request cannot fail on the network and flip the
  // connectivity store (that would leak into the next test).
  keys();
  useConnectivity.setState({ deviceOnline: false, serverReachable: false });
  await mountSettingsScreen(<MyApiKeys />);
  await waitFor(() => expect(screen.getByTestId('settings-offline-state')).toBeTruthy());
  expect(screen.getByTestId('btn-new-api-key').props.accessibilityState.disabled).toBe(true);
});

it('a failed load offers a retry', async () => {
  server.use(
    http.get('https://srv/api/auth/me/api-keys', () => HttpResponse.json({}, { status: 500 })),
  );
  await mountSettingsScreen(<MyApiKeys />);
  await waitFor(() => expect(screen.getByTestId('api-keys-error')).toBeTruthy());
  keys();
  await fireEvent.press(screen.getByTestId('api-keys-retry'));
  await waitFor(() => expect(screen.getByText('Home Assistant')).toBeTruthy());
});
