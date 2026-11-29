import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import Notifications, { channelResult } from '@/screens/settings/Notifications';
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

const MASK = '••••••••';
const me = (role: 'admin' | 'user' = 'admin') =>
  http.get('https://srv/api/mobile/me', () =>
    HttpResponse.json({ id: 1, username: 'a@b.co', email: null, displayName: null, role }),
  );

const config = (over: Record<string, unknown> = {}) => ({
  discordWebhookUrl: MASK,
  discordWebhookConfigured: true,
  discordUsername: 'bookkeeprr',
  discordAvatarUrl: null,
  appriseUrl: '',
  appriseConfigured: false,
  eventGrabSuccess: true,
  eventImportSuccess: true,
  eventFailure: true,
  eventUpdateAvailable: true,
  ...over,
});
const serve = (over: Record<string, unknown> = {}) =>
  server.use(
    http.get('https://srv/api/settings/notifications', () => HttpResponse.json(config(over))),
  );

beforeEach(() => {
  expect(MOCK_CREDS.serverUrl).toBe('https://srv');
  useToasts.setState({ toasts: [] });
  useConnectivity.setState({ deviceOnline: true, serverReachable: true });
  server.use(me());
});

it('shows each channel as set or not, with stored secrets hidden', async () => {
  serve();
  await mountSettingsScreen(<Notifications />);
  await waitFor(() => expect(screen.getByTestId('notif-discord-url-stored')).toBeTruthy());
  expect(screen.getByTestId('notif-discord-username').props.value).toBe('bookkeeprr');
  expect(screen.getByText('Set')).toBeTruthy();
  expect(screen.getByText('Not set')).toBeTruthy();
  expect(screen.getByTestId('notif-apprise-url-input')).toBeTruthy();
  expect(screen.queryByTestId('save-bar')).toBeNull();
});

it('saving sends untouched secrets as blank, keeps the update event and never sends push fields', async () => {
  serve({ eventUpdateAvailable: true });
  let patch: Record<string, unknown> | null = null;
  server.use(
    http.patch('https://srv/api/settings/notifications', async ({ request }) => {
      patch = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ ok: true });
    }),
  );
  await mountSettingsScreen(<Notifications />);
  await waitFor(() => expect(screen.getByTestId('notif-evt-grab')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('notif-evt-grab'));
  await fireEvent.press(screen.getByTestId('save-bar-save'));
  await waitFor(() => expect(patch).not.toBeNull());
  expect(patch).toEqual({
    discordWebhookUrl: '',
    discordUsername: 'bookkeeprr',
    discordAvatarUrl: null,
    appriseUrl: '',
    eventGrabSuccess: false,
    eventImportSuccess: true,
    eventFailure: true,
    eventUpdateAvailable: true,
  });
  await waitFor(() => expect(useToasts.getState().toasts.map((x) => x.message)).toContain('Saved'));
});

it('a replaced webhook and a new Apprise URL are sent, an avatar is trimmed', async () => {
  serve();
  let patch: Record<string, unknown> | null = null;
  server.use(
    http.patch('https://srv/api/settings/notifications', async ({ request }) => {
      patch = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ ok: true });
    }),
  );
  await mountSettingsScreen(<Notifications />);
  await waitFor(() => expect(screen.getByTestId('notif-discord-url-replace')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('notif-discord-url-replace'));
  await fireEvent.changeText(screen.getByTestId('notif-discord-url-input'), 'https://hook');
  await fireEvent.changeText(screen.getByTestId('notif-apprise-url-input'), 'http://apprise/n/x');
  await fireEvent.changeText(screen.getByTestId('notif-discord-avatar'), ' https://a/b.png ');
  await fireEvent.press(screen.getByTestId('save-bar-save'));
  await waitFor(() => expect(patch).not.toBeNull());
  expect(patch).toMatchObject({
    discordWebhookUrl: 'https://hook',
    appriseUrl: 'http://apprise/n/x',
    discordAvatarUrl: 'https://a/b.png',
  });
});

it('discarding restores the saved values', async () => {
  serve();
  await mountSettingsScreen(<Notifications />);
  await waitFor(() => expect(screen.getByTestId('notif-discord-username')).toBeTruthy());
  await fireEvent.changeText(screen.getByTestId('notif-discord-username'), 'other');
  await fireEvent.press(screen.getByTestId('save-bar-discard'));
  expect(screen.getByTestId('notif-discord-username').props.value).toBe('bookkeeprr');
});

it('a refused save says why and keeps the edits', async () => {
  serve();
  server.use(
    http.patch('https://srv/api/settings/notifications', () =>
      HttpResponse.json({ error: 'Webhook URL is not valid' }, { status: 400 }),
    ),
  );
  await mountSettingsScreen(<Notifications />);
  await waitFor(() => expect(screen.getByTestId('notif-evt-grab')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('notif-evt-grab'));
  await fireEvent.press(screen.getByTestId('save-bar-save'));
  await waitFor(() =>
    expect(useToasts.getState().toasts.map((x) => x.message)).toContain('Webhook URL is not valid'),
  );
  expect(screen.getByTestId('save-bar')).toBeTruthy();
});

it('Send test reports each channel', async () => {
  serve();
  server.use(
    http.post('https://srv/api/settings/notifications/test', () =>
      HttpResponse.json({ discord: 'ok', apprise: { error: 'connection refused' } }),
    ),
  );
  await mountSettingsScreen(<Notifications />);
  await waitFor(() => expect(screen.getByTestId('notif-test')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('notif-test'));
  await waitFor(() => expect(screen.getByTestId('notif-result')).toBeTruthy());
  expect(screen.getByText('Discord: sent')).toBeTruthy();
  expect(screen.getByText('Apprise: connection refused')).toBeTruthy();
});

it('Send test is off while there are unsaved changes', async () => {
  serve();
  await mountSettingsScreen(<Notifications />);
  await waitFor(() => expect(screen.getByTestId('notif-evt-grab')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('notif-evt-grab'));
  expect(screen.getByTestId('notif-test').props.accessibilityState.disabled).toBe(true);
  expect(screen.getByText('Save your changes first.')).toBeTruthy();
});

it('channelResult words each outcome', () => {
  expect(channelResult('Discord', 'ok')).toBe('Discord: sent');
  expect(channelResult('Apprise', 'not-configured')).toBe('Apprise: not configured');
  expect(channelResult('Apprise', { error: 'boom' })).toBe('Apprise: boom');
});

it('members get a note and no form', async () => {
  server.use(me('user'));
  serve();
  await mountSettingsScreen(<Notifications />);
  await waitFor(() => expect(screen.getByTestId('notifications-readonly-note')).toBeTruthy());
  expect(screen.queryByTestId('notif-discord')).toBeNull();
});

it('a failed load offers a retry', async () => {
  server.use(
    http.get('https://srv/api/settings/notifications', () =>
      HttpResponse.json({}, { status: 500 }),
    ),
  );
  await mountSettingsScreen(<Notifications />);
  await waitFor(() => expect(screen.getByTestId('notif-error')).toBeTruthy());
  expect(screen.getByTestId('notif-retry')).toBeTruthy();
});
