import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { delay, http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import { MyNotifications } from '@/screens/settings/MyNotifications';
import { useConnectivity } from '@/state/connectivityStore';
import { useToasts } from '@/state/toastStore';
import { mountSettingsScreen } from './helpers/mount';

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

const PREFS = {
  userId: 1,
  eventGrabSuccess: true,
  eventImportSuccess: false,
  eventFailure: true,
  eventUpdateAvailable: true,
  channel: 'email',
};

function setup(role: 'admin' | 'user', email: string | null = 'paul@example.com') {
  server.use(
    http.get('https://srv/api/mobile/me', () =>
      HttpResponse.json({ id: 1, username: 'paul', email, displayName: null, role }),
    ),
    http.get('https://srv/api/auth/me/notifications', () => HttpResponse.json({ prefs: PREFS })),
  );
}

beforeEach(() => {
  useToasts.setState({ toasts: [] });
  useConnectivity.setState({ deviceOnline: true, serverReachable: true });
});

it('shows the four events for an admin with their current state and the email', async () => {
  setup('admin');
  await mountSettingsScreen(<MyNotifications />);
  await waitFor(() => expect(screen.getByTestId('notif-toggle-eventGrabSuccess')).toBeTruthy());
  expect(screen.getByText('paul@example.com')).toBeTruthy();
  expect(screen.getByTestId('notif-toggle-eventGrabSuccess').props.accessibilityState.checked).toBe(
    true,
  );
  expect(
    screen.getByTestId('notif-toggle-eventImportSuccess').props.accessibilityState.checked,
  ).toBe(false);
  expect(screen.getByText('New bookkeeprr version')).toBeTruthy();
  expect(screen.getByText(/Email sending isn't switched on for this server yet/)).toBeTruthy();
  expect(screen.getByText(/set up under Server notifications/)).toBeTruthy();
});

it('hides the update event for a member and points server alerts to an admin', async () => {
  setup('user');
  await mountSettingsScreen(<MyNotifications />);
  await waitFor(() => expect(screen.getByTestId('notif-toggle-eventFailure')).toBeTruthy());
  expect(screen.queryByText('New bookkeeprr version')).toBeNull();
  expect(screen.getByText(/are set by an admin/)).toBeTruthy();
});

it('flipping a switch patches only that event and confirms', async () => {
  setup('admin');
  let body: unknown = null;
  server.use(
    http.patch('https://srv/api/auth/me/notifications', async ({ request }) => {
      body = await request.json();
      return HttpResponse.json({ prefs: { ...PREFS, eventImportSuccess: true } });
    }),
  );
  await mountSettingsScreen(<MyNotifications />);
  await waitFor(() => expect(screen.getByTestId('notif-toggle-eventImportSuccess')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('notif-toggle-eventImportSuccess'));
  await waitFor(() => expect(body).toEqual({ eventImportSuccess: true }));
  await waitFor(() =>
    expect(
      screen.getByTestId('notif-toggle-eventImportSuccess').props.accessibilityState.checked,
    ).toBe(true),
  );
  expect(useToasts.getState().toasts.map((x) => x.message)).toContain('Saved');
});

it('a refused change flips the switch back and says so', async () => {
  setup('admin');
  server.use(
    http.patch('https://srv/api/auth/me/notifications', () =>
      HttpResponse.json({ message: 'Invalid request body' }, { status: 400 }),
    ),
  );
  await mountSettingsScreen(<MyNotifications />);
  await waitFor(() => expect(screen.getByTestId('notif-toggle-eventFailure')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('notif-toggle-eventFailure'));
  await waitFor(() =>
    expect(useToasts.getState().toasts.map((x) => x.message)).toContain('Invalid request body'),
  );
  expect(screen.getByTestId('notif-toggle-eventFailure').props.accessibilityState.checked).toBe(
    true,
  );
});

it('asks for an email when the account has none', async () => {
  setup('user', null);
  await mountSettingsScreen(<MyNotifications />);
  await waitFor(() => expect(screen.getByTestId('notifications-no-email')).toBeTruthy());
});

it('offline with nothing loaded shows the offline state', async () => {
  setup('user');
  // A paused query offline never answers: model it as a request that hangs,
  // or a fast mock answer could replace the offline state before the assert.
  server.use(
    http.get('https://srv/api/auth/me/notifications', async () => {
      await delay('infinite');
      return HttpResponse.json({});
    }),
  );
  useConnectivity.setState({ deviceOnline: false, serverReachable: false });
  await mountSettingsScreen(<MyNotifications />);
  await waitFor(() => expect(screen.getByTestId('settings-offline-state')).toBeTruthy());
});
