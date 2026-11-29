import AsyncStorage from '@react-native-async-storage/async-storage';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import ServerUrl, { recentWhen } from '@/screens/onboarding/ServerUrl';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { useOnboarding } from '@/state/onboardingStore';
import { useConnectivity } from '@/state/connectivityStore';
import { rememberServer } from '@/lib/recent-urls';

// Probes go through the shared MSW handlers (tests/mocks/onboarding-fixtures.ts):
// https://srv is a set-up server, https://srv-new has no admin yet,
// https://srv-notbk answers with HTML.

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({ navigate: mockNavigate, goBack: jest.fn() }),
    useRoute: () => ({ params: undefined }),
  };
});

beforeEach(async () => {
  mockNavigate.mockReset();
  useOnboarding.getState().reset();
  await AsyncStorage.clear();
});

function renderScreen() {
  return render(
    <ThemeProvider>
      <ServerUrl />
    </ThemeProvider>,
  );
}

async function typeAndContinue(value: string) {
  await fireEvent.changeText(screen.getByTestId('input-server-url'), value);
  const btn = screen.getByTestId('btn-connect');
  await waitFor(() => expect(btn.props.accessibilityState?.disabled).toBeFalsy());
  await fireEvent.press(btn);
}

it('keeps Continue disabled until an address is entered', async () => {
  await renderScreen();
  expect(screen.getByTestId('btn-connect').props.accessibilityState?.disabled).toBe(true);
});

it('says which URL it will use for a bare host', async () => {
  await renderScreen();
  await fireEvent.changeText(screen.getByTestId('input-server-url'), 'books.lan:8787/');
  expect(screen.getByTestId('server-url-normalized').props.children).toBe('https://books.lan:8787');
});

it('goes to sign-in for a server that is set up, and keeps the handshake', async () => {
  await renderScreen();
  await typeAndContinue('https://srv');
  await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('SignIn'));
  expect(useOnboarding.getState().serverUrl).toBe('https://srv');
  expect(useOnboarding.getState().handshake?.brand).toBe('bookkeeprr');
});

it('goes to "not set up" when the server has no admin yet', async () => {
  await renderScreen();
  await typeAndContinue('https://srv-new');
  await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('NotSetUp'));
});

it("says when the address answers but isn't bookkeeprr", async () => {
  await renderScreen();
  await typeAndContinue('https://srv-notbk');
  expect(await screen.findByText("That isn't a bookkeeprr server")).toBeTruthy();
  expect(mockNavigate).not.toHaveBeenCalled();
});

it("says when the server can't be reached", async () => {
  const spy = jest
    .spyOn(globalThis, 'fetch')
    .mockRejectedValueOnce(new TypeError('Network request failed'));
  await renderScreen();
  await typeAndContinue('https://nope.lan');
  expect(await screen.findByText("Can't reach that server")).toBeTruthy();
  spy.mockRestore();
});

it('offers the certificate review for a self-signed server', async () => {
  const spy = jest
    .spyOn(globalThis, 'fetch')
    .mockRejectedValueOnce(new Error('self-signed certificate in certificate chain'));
  await renderScreen();
  await typeAndContinue('https://selfsigned.lan');
  await waitFor(() => expect(screen.getByTestId('ssl-warning')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('btn-trust-cert'));
  expect(mockNavigate).toHaveBeenCalledWith('TrustCert');
  spy.mockRestore();
});

it('lists recent servers with the account and connects on tap', async () => {
  await rememberServer('https://srv', 'paul@example.com', Date.now());
  await renderScreen();
  expect(await screen.findByText('srv')).toBeTruthy();
  expect(screen.getByText('paul@example.com · Signed in today')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('recent-url-0'));
  await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('SignIn'));
});

it('shows the offline screen instead of the form without a network', async () => {
  useConnectivity.setState({ deviceOnline: false });
  await renderScreen();
  expect(screen.getByTestId('screen-offline')).toBeTruthy();
  expect(screen.queryByTestId('input-server-url')).toBeNull();
});

describe('recentWhen', () => {
  const now = Date.UTC(2026, 10, 21, 12);
  it('formats relative days, then a date', () => {
    expect(recentWhen(undefined, now)).toBeNull();
    expect(recentWhen(now - 1000, now)).toBe('Signed in today');
    expect(recentWhen(now - 86_400_000, now)).toBe('Signed in yesterday');
    expect(recentWhen(now - 2 * 86_400_000, now)).toBe('Signed in 2 days ago');
    expect(recentWhen(Date.UTC(2026, 9, 3, 12), now)).toBe('Last used Oct 3');
  });
});

describe('plain http (MP-12)', () => {
  it('refuses http outside the home network before any request, with the https guide', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');
    try {
      await renderScreen();
      await typeAndContinue('http://bookkeeprr.example.com');
      await waitFor(() => expect(screen.getByTestId('err-insecure')).toBeTruthy());
      expect(screen.getByText('Use https for servers outside your home network')).toBeTruthy();
      expect(screen.getByTestId('btn-https-guide')).toBeTruthy();
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(mockNavigate).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('shows the unencrypted note for a home-network http address, and none for https', async () => {
    await renderScreen();
    await fireEvent.changeText(screen.getByTestId('input-server-url'), 'http://192.168.1.5:8787');
    expect(screen.getByTestId('unencrypted-note')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('input-server-url'), 'https://srv');
    expect(screen.queryByTestId('unencrypted-note')).toBeNull();
  });
});

describe('round 3 address handling', () => {
  const HANDSHAKE = {
    brand: 'bookkeeprr',
    server_version: '1.2.0',
    supported_auth_modes: ['password'],
    setup_required: false,
    admin_exists: true,
  };

  it('a bare home address whose https fails on TLS continues over http and remembers why (MP3-2)', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockRejectedValueOnce(new Error('SSL routines: wrong version number'))
      .mockResolvedValueOnce(new Response(JSON.stringify(HANDSHAKE), { status: 200 }));
    try {
      await renderScreen();
      await typeAndContinue('192.168.1.10:8787');
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('SignIn'));
      expect(useOnboarding.getState().serverUrl).toBe('http://192.168.1.10:8787');
      expect(useOnboarding.getState().httpsFailedFor).toBe('http://192.168.1.10:8787');
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('a backslash address is refused before any request (MP3-3)', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');
    try {
      await renderScreen();
      await typeAndContinue('http://evil.example.com\\.local');
      await waitFor(() => expect(screen.getByTestId('err-insecure')).toBeTruthy());
      expect(screen.getByText(/isn't valid/)).toBeTruthy();
      expect(screen.queryByTestId('btn-https-guide')).toBeNull();
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });
});

// MP3-5: iOS blocks home-network addresses until Local Network is allowed.
describe('Local Network hint (MP3-5)', () => {
  it('mentions the iOS Local Network setting for an unreachable home address', async () => {
    const spy = jest
      .spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(new TypeError('Network request failed'));
    try {
      await renderScreen();
      await typeAndContinue('https://nas.lan:8787');
      expect(await screen.findByText("Can't reach that server")).toBeTruthy();
      expect(screen.getByText(/Local Network/)).toBeTruthy();
    } finally {
      spy.mockRestore();
    }
  });

  it('does not mention it for a public address', async () => {
    const spy = jest
      .spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(new TypeError('Network request failed'));
    try {
      await renderScreen();
      await typeAndContinue('https://bookkeeprr.example.com');
      expect(await screen.findByText("Can't reach that server")).toBeTruthy();
      expect(screen.queryByText(/Local Network/)).toBeNull();
    } finally {
      spy.mockRestore();
    }
  });
});
