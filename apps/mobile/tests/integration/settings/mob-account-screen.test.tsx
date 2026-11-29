import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MobAccount } from '@/screens/settings/MobAccount';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { tokenStore } from '@/auth/token-store';
import { useConnectivity } from '@/state/connectivityStore';
import { useToasts } from '@/state/toastStore';
import { server } from '../../mocks/server';
import { http, HttpResponse } from 'msw';
import { launchImageLibrary } from 'react-native-image-picker';

const mockAccountBytes = jest.fn().mockResolvedValue(0);
const mockRemoveAccountDownloads = jest.fn().mockResolvedValue(undefined);
const mockAccountTarget = jest.fn().mockResolvedValue({ slug: '@abc', owner: {} });
jest.mock('@/state/readerDownloadsStore', () => ({
  ...jest.requireActual('@/state/readerDownloadsStore'),
  currentAccountDownloadsBytes: () => mockAccountBytes(),
  currentAccountDownloads: () => mockAccountTarget(),
  removeAccountDownloads: (t: unknown) => mockRemoveAccountDownloads(t),
}));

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

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();

jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: mockNavigate,
      goBack: mockGoBack,
      getParent: jest.fn(() => ({ navigate: jest.fn() })),
      addListener: jest.fn(() => () => undefined),
      isFocused: () => true,
    }),
    useRoute: () => ({ params: {}, key: 'mock-route', name: 'MobAccount' }),
    useFocusEffect: (cb: () => void | (() => void)) => {
      cb();
    },
    useIsFocused: () => true,
  };
});

type AccountOverrides = Partial<{
  avatarUrl: string | null;
  username: string;
  email: string | null;
  displayName: string | null;
  authSource: 'local' | 'oidc' | 'forward_auth';
  totpEnabledAt: number | null;
  soleAdmin: boolean;
}>;

function account(over: AccountOverrides = {}) {
  server.use(
    http.get('https://srv/api/auth/me', () =>
      HttpResponse.json({
        user: {
          id: 1,
          username: 'paul@example.com',
          email: 'paul@example.com',
          displayName: 'Paul',
          role: 'admin',
          mustChangePassword: false,
          avatarUrl: null,
          authSource: 'local',
          totpEnabledAt: null,
          soleAdmin: false,
          ...over,
        },
      }),
    ),
    http.get('https://srv/api/mobile/me', () =>
      HttpResponse.json({
        id: 1,
        username: over.username ?? 'paul@example.com',
        email: 'paul@example.com',
        displayName: 'Paul',
        role: 'admin',
      }),
    ),
  );
}

async function renderScreen() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  await act(async () => {
    await render(
      <ThemeProvider>
        <AuthProvider>
          <QueryClientProvider client={qc}>
            <MobAccount />
          </QueryClientProvider>
        </AuthProvider>
      </ThemeProvider>,
    );
  });
  await waitFor(() => expect(screen.getByTestId('account-details')).toBeTruthy());
}

beforeEach(() => {
  mockNavigate.mockClear();
  mockGoBack.mockClear();
  useToasts.setState({ toasts: [] });
  useConnectivity.setState({ deviceOnline: true, serverReachable: true });
  (tokenStore.clear as jest.Mock).mockClear();
});

it('shows details with a read-only email, password and two-factor for a local account', async () => {
  account();
  await renderScreen();
  expect(screen.getByTestId('account-display-name').props.value).toBe('Paul');
  expect(screen.getByTestId('account-email-readonly')).toBeTruthy();
  expect(screen.getByText('paul@example.com')).toBeTruthy();
  expect(screen.getByTestId('account-password')).toBeTruthy();
  expect(screen.getByText('Off')).toBeTruthy();
  expect(screen.queryByTestId('save-bar')).toBeNull();
  // No photo yet: an upload button and the Gravatar note, nothing to remove.
  expect(screen.getByText('Upload photo')).toBeTruthy();
  expect(screen.getByText('Upload a photo, or we use your Gravatar.')).toBeTruthy();
  expect(screen.queryByTestId('btn-remove-photo')).toBeNull();
});

it('the two-factor row opens the setup flow', async () => {
  account();
  await renderScreen();
  await fireEvent.press(screen.getByTestId('row-mob-totp'));
  expect(mockNavigate).toHaveBeenCalledWith('MobTotp');
});

it('shows On when two-factor is enabled', async () => {
  account({ totpEnabledAt: 1_700_000_000_000 });
  await renderScreen();
  expect(screen.getByText('On')).toBeTruthy();
});

it('editing the display name shows the save bar; Save sends the new name', async () => {
  account();
  let body: unknown = null;
  server.use(
    http.patch('https://srv/api/auth/me/profile', async ({ request }) => {
      body = await request.json();
      return HttpResponse.json({
        user: {
          id: 1,
          username: 'paul@example.com',
          displayName: 'Paulie',
          email: 'paul@example.com',
          role: 'admin',
        },
      });
    }),
  );
  await renderScreen();
  await fireEvent.changeText(screen.getByTestId('account-display-name'), 'Paulie');
  await waitFor(() => expect(screen.getByTestId('save-bar')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('save-bar-save'));
  await waitFor(() => expect(body).toEqual({ displayName: 'Paulie' }));
  await waitFor(() => expect(screen.queryByTestId('save-bar')).toBeNull());
  expect(useToasts.getState().toasts.map((x) => x.message)).toContain('Profile saved');
});

it('Discard restores the saved name', async () => {
  account();
  await renderScreen();
  await fireEvent.changeText(screen.getByTestId('account-display-name'), 'Someone');
  await waitFor(() => expect(screen.getByTestId('save-bar-discard')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('save-bar-discard'));
  expect(screen.getByTestId('account-display-name').props.value).toBe('Paul');
});

it('a legacy sign-in name keeps an editable, validated email', async () => {
  account({ username: 'paul', email: 'paul@example.com' });
  await renderScreen();
  expect(screen.queryByTestId('account-email-readonly')).toBeNull();
  await fireEvent.changeText(screen.getByTestId('account-email'), 'nope');
  await waitFor(() => expect(screen.getByTestId('account-email-error')).toBeTruthy());
  expect(screen.getByTestId('save-bar-save').props.accessibilityState.disabled).toBe(true);
});

it('Change password stays disabled until valid, then posts and clears the fields', async () => {
  account();
  let body: unknown = null;
  server.use(
    http.post('https://srv/api/auth/change-password', async ({ request }) => {
      body = await request.json();
      return HttpResponse.json({ ok: true });
    }),
  );
  await renderScreen();
  const btn = () => screen.getByTestId('btn-change-password');
  expect(btn().props.accessibilityState.disabled).toBe(true);
  await fireEvent.changeText(screen.getByTestId('account-current-password'), 'old-password');
  await fireEvent.changeText(screen.getByTestId('account-new-password'), 'short');
  expect(screen.getByText('3 more characters')).toBeTruthy();
  await fireEvent.changeText(screen.getByTestId('account-new-password'), 'a-new-password');
  await fireEvent.changeText(screen.getByTestId('account-confirm-password'), 'different');
  expect(screen.getByText("Doesn't match.")).toBeTruthy();
  expect(btn().props.accessibilityState.disabled).toBe(true);
  await fireEvent.changeText(screen.getByTestId('account-confirm-password'), 'a-new-password');
  expect(btn().props.accessibilityState.disabled).toBe(false);
  await fireEvent.press(btn());
  await waitFor(() =>
    expect(body).toEqual({ currentPassword: 'old-password', newPassword: 'a-new-password' }),
  );
  await waitFor(() => expect(screen.getByTestId('account-current-password').props.value).toBe(''));
  expect(useToasts.getState().toasts.map((x) => x.message)).toContain(
    'Password changed. Other devices were signed out.',
  );
});

it('a wrong current password shows on that field and does not sign out', async () => {
  account();
  server.use(
    http.post('https://srv/api/auth/change-password', () =>
      HttpResponse.json({ message: 'Current password incorrect' }, { status: 403 }),
    ),
  );
  await renderScreen();
  await fireEvent.changeText(screen.getByTestId('account-current-password'), 'wrong');
  await fireEvent.changeText(screen.getByTestId('account-new-password'), 'a-new-password');
  await fireEvent.changeText(screen.getByTestId('account-confirm-password'), 'a-new-password');
  await fireEvent.press(screen.getByTestId('btn-change-password'));
  await waitFor(() => expect(screen.getByTestId('account-current-password-error')).toBeTruthy());
  expect(screen.getByText('Current password incorrect')).toBeTruthy();
  expect(tokenStore.clear).not.toHaveBeenCalled();
});

it('single sign-on accounts see the sign-in note instead of password and two-factor', async () => {
  account({ username: 'paul', authSource: 'oidc' });
  await renderScreen();
  expect(screen.getByTestId('account-sso')).toBeTruthy();
  expect(screen.queryByTestId('account-password')).toBeNull();
  expect(screen.queryByTestId('row-mob-totp')).toBeNull();
  expect(screen.queryByTestId('btn-delete-account')).toBeNull();
  expect(screen.getByText(/an admin removes it in Settings > Users/)).toBeTruthy();
});

it('the only admin cannot delete the account and is told why', async () => {
  account({ soleAdmin: true });
  await renderScreen();
  expect(screen.getByTestId('account-delete-blocked')).toBeTruthy();
  expect(screen.queryByTestId('btn-delete-account')).toBeNull();
});

it('Delete asks for the password, calls the server and signs this phone out', async () => {
  account();
  let body: unknown = null;
  server.use(
    http.delete('https://srv/api/auth/me', async ({ request }) => {
      body = await request.json();
      return HttpResponse.json({ ok: true });
    }),
  );
  await renderScreen();
  await fireEvent.press(screen.getByTestId('btn-delete-account'));
  const confirm = () => screen.getByTestId('btn-delete-confirm');
  expect(confirm().props.accessibilityState.disabled).toBe(true);
  await fireEvent.changeText(screen.getByTestId('account-delete-password'), 'my-password');
  await fireEvent.press(confirm());
  await waitFor(() => expect(body).toEqual({ currentPassword: 'my-password' }));
  await waitFor(() => expect(tokenStore.clear).toHaveBeenCalled());
});

// R9-6: deleting the account offers to remove its downloads, on by default.
it('offline, the fields stay editable and the Save bar says Reconnect to save', async () => {
  account();
  await renderScreen();
  await fireEvent.changeText(screen.getByTestId('account-display-name'), 'Paulie');
  await waitFor(() => expect(screen.getByTestId('save-bar-save')).toBeTruthy());
  expect(screen.getByTestId('save-bar-save').props.accessibilityState.disabled).toBeFalsy();
  await act(async () => {
    useConnectivity.setState({ deviceOnline: false });
  });
  expect(screen.getByTestId('account-display-name').props.editable).not.toBe(false);
  expect(screen.getByText('Reconnect to save')).toBeTruthy();
  expect(screen.getByTestId('save-bar-save').props.accessibilityState.disabled).toBe(true);
  await act(async () => {
    useConnectivity.setState({ deviceOnline: true });
  });
  expect(screen.queryByText('Reconnect to save')).toBeNull();
  expect(screen.getByTestId('save-bar-save').props.accessibilityState.disabled).toBeFalsy();
});

describe('downloads on delete', () => {
  beforeEach(() => {
    mockAccountBytes.mockReset();
    mockRemoveAccountDownloads.mockReset().mockResolvedValue(undefined);
    mockAccountTarget.mockReset().mockResolvedValue({ slug: '@abc', owner: {} });
    server.use(http.delete('https://srv/api/auth/me', () => HttpResponse.json({ ok: true })));
  });

  async function openDelete() {
    account();
    await renderScreen();
    await fireEvent.press(screen.getByTestId('btn-delete-account'));
    await fireEvent.changeText(screen.getByTestId('account-delete-password'), 'my-password');
  }

  it('shows the size and removes them by default', async () => {
    mockAccountBytes.mockResolvedValue(3 * 1024 * 1024);
    await openDelete();
    await waitFor(() => expect(screen.getByTestId('account-delete-downloads')).toBeTruthy());
    expect(screen.getByText('3.0 MiB')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('btn-delete-confirm'));
    await waitFor(() => expect(tokenStore.clear).toHaveBeenCalled());
    expect(mockRemoveAccountDownloads).toHaveBeenCalledTimes(1);
  });

  it('turned off, the downloads stay', async () => {
    mockAccountBytes.mockResolvedValue(3 * 1024 * 1024);
    await openDelete();
    await waitFor(() => expect(screen.getByTestId('account-delete-downloads')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('account-delete-downloads-toggle'));
    await fireEvent.press(screen.getByTestId('btn-delete-confirm'));
    await waitFor(() => expect(tokenStore.clear).toHaveBeenCalled());
    expect(mockRemoveAccountDownloads).not.toHaveBeenCalled();
  });

  it('R10-4: the server refusing removes nothing', async () => {
    mockAccountBytes.mockResolvedValue(1024);
    server.use(
      http.delete('https://srv/api/auth/me', () =>
        HttpResponse.json({ message: 'Current password incorrect' }, { status: 403 }),
      ),
    );
    await openDelete();
    await waitFor(() => expect(screen.getByTestId('account-delete-downloads')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('btn-delete-confirm'));
    await waitFor(() => expect(screen.getByTestId('account-delete-password-error')).toBeTruthy());
    expect(mockRemoveAccountDownloads).not.toHaveBeenCalled();
    expect(tokenStore.clear).not.toHaveBeenCalled();
  });

  it('R10-4: the target is taken before the server call; a failed removal is told after sign-out', async () => {
    mockAccountBytes.mockResolvedValue(1024);
    const order: string[] = [];
    mockAccountTarget.mockImplementation(async () => {
      order.push('target');
      return { slug: '@abc', owner: {} };
    });
    server.use(
      http.delete('https://srv/api/auth/me', () => {
        order.push('delete');
        return HttpResponse.json({ ok: true });
      }),
    );
    mockRemoveAccountDownloads.mockRejectedValue(new Error('1 folder(s) could not be removed'));
    await openDelete();
    await waitFor(() => expect(screen.getByTestId('account-delete-downloads')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('btn-delete-confirm'));
    await waitFor(() => expect(tokenStore.clear).toHaveBeenCalled());
    expect(order).toEqual(['target', 'delete']);
    expect(mockRemoveAccountDownloads).toHaveBeenCalledWith({ slug: '@abc', owner: {} });
    await waitFor(() =>
      expect(useToasts.getState().toasts.map((t) => t.message)).toContain(
        'Some downloads could not be removed from this device',
      ),
    );
  });

  it('R10-4: no account folder known: nothing to remove, the deletion still completes', async () => {
    mockAccountBytes.mockResolvedValue(1024);
    mockAccountTarget.mockResolvedValue(null);
    await openDelete();
    await waitFor(() => expect(screen.getByTestId('account-delete-downloads')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('btn-delete-confirm'));
    await waitFor(() => expect(tokenStore.clear).toHaveBeenCalled());
    expect(mockRemoveAccountDownloads).not.toHaveBeenCalled();
  });

  it('no downloads: no choice shown', async () => {
    mockAccountBytes.mockResolvedValue(0);
    await openDelete();
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByTestId('account-delete-downloads')).toBeNull();
  });
});

it('a wrong password on delete shows the server message and keeps the session', async () => {
  account();
  server.use(
    http.delete('https://srv/api/auth/me', () =>
      HttpResponse.json({ message: 'Current password incorrect' }, { status: 403 }),
    ),
  );
  await renderScreen();
  await fireEvent.press(screen.getByTestId('btn-delete-account'));
  await fireEvent.changeText(screen.getByTestId('account-delete-password'), 'nope');
  await fireEvent.press(screen.getByTestId('btn-delete-confirm'));
  await waitFor(() => expect(screen.getByTestId('account-delete-password-error')).toBeTruthy());
  expect(tokenStore.clear).not.toHaveBeenCalled();
});

it('shows a retry state when the account cannot be loaded', async () => {
  server.use(
    http.get('https://srv/api/auth/me', () => HttpResponse.json({}, { status: 500 })),
    http.get('https://srv/api/mobile/me', () => HttpResponse.json({}, { status: 500 })),
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    await render(
      <ThemeProvider>
        <AuthProvider>
          <QueryClientProvider client={qc}>
            <MobAccount />
          </QueryClientProvider>
        </AuthProvider>
      </ThemeProvider>,
    );
  });
  await waitFor(() => expect(screen.getByTestId('account-error')).toBeTruthy());
  expect(screen.getByTestId('account-retry')).toBeTruthy();
});

describe('profile photo', () => {
  const pick = launchImageLibrary as jest.Mock;

  function toasts(): string[] {
    return useToasts.getState().toasts.map((x) => x.message);
  }

  it('Upload photo picks a photo and posts it as multipart', async () => {
    account();
    let contentType: string | null = null;
    server.use(
      http.post('https://srv/api/auth/me/avatar', ({ request }) => {
        contentType = request.headers.get('content-type');
        return HttpResponse.json({ avatarUrl: '/api/auth/me/avatar/1' });
      }),
    );
    pick.mockResolvedValueOnce({
      assets: [
        { uri: 'file:///tmp/p.jpg', type: 'image/jpeg', fileName: 'p.jpg', fileSize: 120_000 },
      ],
    });
    await renderScreen();
    await fireEvent.press(screen.getByTestId('btn-change-photo'));
    await waitFor(() => expect(toasts()).toContain('Photo updated'));
    expect(contentType).toMatch(/^multipart\/form-data/);
    expect(pick).toHaveBeenCalledWith(
      expect.objectContaining({ mediaType: 'photo', selectionLimit: 1, maxWidth: 512 }),
    );
  });

  it('a cancelled pick sends nothing', async () => {
    account();
    const hit = jest.fn();
    server.use(
      http.post('https://srv/api/auth/me/avatar', () => {
        hit();
        return HttpResponse.json({ avatarUrl: '/api/auth/me/avatar/1' });
      }),
    );
    await renderScreen();
    await act(async () => {
      await fireEvent.press(screen.getByTestId('btn-change-photo'));
    });
    expect(hit).not.toHaveBeenCalled();
    expect(toasts()).toEqual([]);
  });

  it('a photo the server rejects shows why', async () => {
    account();
    server.use(
      http.post('https://srv/api/auth/me/avatar', () =>
        HttpResponse.json({ message: 'File too large' }, { status: 413 }),
      ),
    );
    pick.mockResolvedValueOnce({
      assets: [{ uri: 'file:///tmp/p.png', type: 'image/png', fileSize: 900_000 }],
    });
    await renderScreen();
    await fireEvent.press(screen.getByTestId('btn-change-photo'));
    await waitFor(() => expect(toasts()).toContain('That photo is too big. Pick one under 1 MB.'));
    expect(tokenStore.clear).not.toHaveBeenCalled();
  });

  it('with a photo, Change photo and Remove photo show; Remove deletes it', async () => {
    account({ avatarUrl: '/api/auth/me/avatar/1' });
    const del = jest.fn();
    server.use(
      http.delete('https://srv/api/auth/me/avatar', () => {
        del();
        return HttpResponse.json({ ok: true });
      }),
    );
    await renderScreen();
    expect(screen.getByText('Change photo')).toBeTruthy();
    expect(screen.getByText('Your photo.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('btn-remove-photo'));
    await waitFor(() => expect(toasts()).toContain('Photo removed'));
    expect(del).toHaveBeenCalledTimes(1);
  });
});
