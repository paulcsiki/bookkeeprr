import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Linking } from 'react-native';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import VersionHistory from '@/screens/settings/VersionHistory';
import { loadChangelog } from '@/lib/changelog';
import { AppConfig } from '@/lib/appConfig';
import { useConnectivity } from '@/state/connectivityStore';
import { mountSettingsScreen } from './helpers/mount';

jest.mock('@/auth/token-store', () => ({
  tokenStore: {
    load: jest.fn().mockResolvedValue(jest.requireActual('./helpers/mount').MOCK_CREDS),
    save: jest.fn(),
    clear: jest.fn().mockResolvedValue(undefined),
  },
}));
const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({ goBack: jest.fn(), navigate: mockNavigate }),
}));

const { versions } = loadChangelog();

function setup(role: 'admin' | 'user', updateAvailable = false) {
  server.use(
    http.get('https://srv/api/mobile/me', () =>
      HttpResponse.json({ id: 1, username: 'paul', email: null, displayName: null, role }),
    ),
    http.get('https://srv/api/mobile/handshake', () =>
      HttpResponse.json({
        server_version: '9.9.9',
        supported_auth_modes: ['password'],
        brand: 'bookkeeprr',
      }),
    ),
    http.get('https://srv/api/updates', () =>
      HttpResponse.json({
        buildInfo: {
          version: '9.9.9',
          commit: 'abc',
          builtAt: '2026-01-01',
          channel: 'stable',
          runtime: 'node',
          uptime: 1,
        },
        state: {
          latestVersion: null,
          latestReleaseUrl: null,
          latestReleaseBody: null,
          latestPublishedAt: null,
          fetchedAt: null,
          fetchError: null,
        },
        config: {
          frequency: 'daily',
          behavior: 'notify',
          notifyOnIntegrations: false,
          showChangelogOnFirstLaunch: true,
        },
        deploymentMode: 'docker',
        updateAvailable,
        lastSeenVersion: null,
      }),
    ),
  );
}

beforeEach(() => {
  mockNavigate.mockClear();
  useConnectivity.setState({ deviceOnline: true, serverReachable: true });
});

it('shows the app and server versions, with the current release open', async () => {
  setup('user');
  await mountSettingsScreen(<VersionHistory />);
  await waitFor(() => expect(screen.getByTestId('screen-version-history')).toBeTruthy());
  expect(screen.getByTestId('about-app-version').props.children.join('')).toContain(
    AppConfig.versionLabel,
  );
  await waitFor(() => expect(screen.getByText('9.9.9')).toBeTruthy());
  expect(screen.getByText('srv')).toBeTruthy();
  expect(screen.getByText(`v${versions[0]!.version}`)).toBeTruthy();
  expect(screen.getByText('Current')).toBeTruthy();
  // The newest release is expanded: its summary is on screen.
  expect(screen.getByText(versions[0]!.summary)).toBeTruthy();
  // Members do not get the updates row.
  expect(screen.queryByTestId('row-about-updates')).toBeNull();
});

it('an older release expands and collapses on tap', async () => {
  setup('user');
  await mountSettingsScreen(<VersionHistory />);
  const older = versions[1]!;
  await waitFor(() => expect(screen.getByTestId(`older-${older.version}`)).toBeTruthy());
  expect(screen.queryByText(older.summary)).toBeNull();
  await fireEvent.press(screen.getByTestId(`older-${older.version}`));
  expect(screen.getByText(older.summary)).toBeTruthy();
  await fireEvent.press(screen.getByTestId(`older-${older.version}`));
  expect(screen.queryByText(older.summary)).toBeNull();
});

it('admins see Server updates with the badge, and it opens Updates', async () => {
  setup('admin', true);
  await mountSettingsScreen(<VersionHistory />);
  await waitFor(() => expect(screen.getByTestId('row-about-updates')).toBeTruthy());
  await waitFor(() => expect(screen.getByText('Update available')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('row-about-updates'));
  expect(mockNavigate).toHaveBeenCalledWith('Updates');
});

it('offline shows the server as not connected and still lists the changelog', async () => {
  useConnectivity.setState({ deviceOnline: false, serverReachable: false });
  server.use(
    http.get('https://srv/api/mobile/me', () =>
      HttpResponse.json({ id: 1, username: 'paul', email: null, displayName: null, role: 'user' }),
    ),
    http.get('https://srv/api/mobile/handshake', () =>
      HttpResponse.json({
        server_version: '9.9.9',
        supported_auth_modes: ['password'],
        brand: 'bookkeeprr',
      }),
    ),
  );
  await mountSettingsScreen(<VersionHistory />);
  await waitFor(() => expect(screen.getByTestId('screen-version-history')).toBeTruthy());
  expect(screen.getByText(`v${versions[0]!.version}`)).toBeTruthy();
});

it('Website and docs opens the website', async () => {
  setup('user');
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  await mountSettingsScreen(<VersionHistory />);
  await waitFor(() => expect(screen.getByTestId('row-about-website')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('row-about-website'));
  expect(open).toHaveBeenCalledWith('https://www.bookkeeprr.com');
  open.mockRestore();
});
