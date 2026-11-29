import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Users from '@/screens/settings/Users';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { server } from '../../mocks/server';
import { http, HttpResponse } from 'msw';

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
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: mockNavigate,
      goBack: jest.fn(),
      addListener: jest.fn(() => () => undefined),
    }),
  };
});

function renderUsers() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <Users />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

// Note: the create-user flow (POST body + server 409) moved to a dedicated
// pushed screen and is covered by create-user-screen.test.tsx. The Users screen
// now only navigates to it (asserted there too).

// --- UserActionsSheet --------------------------------------------------------

const adminMe = () =>
  http.get('https://srv/api/mobile/me', () =>
    HttpResponse.json({ id: 1, username: 'admin', email: null, displayName: null, role: 'admin' }),
  );

// One standard, enabled user (id 2) is enough to drive every action.
const usersList = () =>
  http.get('https://srv/api/users', () =>
    HttpResponse.json({
      users: [
        {
          id: 2,
          username: 'sofia',
          email: 'sofia@example.com',
          role: 'user',
          source: 'local',
          disabled: false,
          createdAt: '2026-02-12T00:00:00Z',
          lastLoginAt: null,
        },
      ],
    }),
  );

async function openActions(id: number) {
  await renderUsers();
  const btn = await screen.findByTestId(`user-actions-${id}`);
  await act(async () => {
    await fireEvent.press(btn);
  });
  await screen.findByTestId(`user-actions-sheet-${id}`);
}

it('delete asks in a sheet first, then fires DELETE', async () => {
  let deleteCount = 0;
  server.use(
    adminMe(),
    usersList(),
    http.delete('https://srv/api/users/2', () => {
      deleteCount += 1;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  await openActions(2);

  // The row only opens the confirm sheet: no DELETE yet.
  await act(async () => {
    await fireEvent.press(screen.getByTestId('ua-delete'));
  });
  expect(await screen.findByText('Delete sofia?')).toBeTruthy();
  expect(deleteCount).toBe(0);

  await act(async () => {
    await fireEvent.press(screen.getByTestId('ua-delete-sheet-confirm'));
  });
  await waitFor(() => expect(deleteCount).toBe(1));
});

it('surfaces a 409 from a role toggle in the actions sheet', async () => {
  server.use(
    adminMe(),
    usersList(),
    http.patch('https://srv/api/users/2', () =>
      HttpResponse.json({ message: 'Cannot demote the last admin' }, { status: 409 }),
    ),
  );
  await openActions(2);
  await act(async () => {
    await fireEvent.press(screen.getByTestId('ua-role'));
  });
  await waitFor(() => expect(screen.getByTestId('user-actions-error')).toBeTruthy());
  expect(screen.getByText('Cannot demote the last admin')).toBeTruthy();
});

it('a 409 on delete goes back to the actions with the server message', async () => {
  server.use(
    adminMe(),
    usersList(),
    http.delete('https://srv/api/users/2', () =>
      HttpResponse.json({ message: 'You cannot delete yourself' }, { status: 409 }),
    ),
  );
  await openActions(2);
  await act(async () => {
    await fireEvent.press(screen.getByTestId('ua-delete'));
  });
  const confirm = await screen.findByTestId('ua-delete-sheet-confirm');
  await act(async () => {
    await fireEvent.press(confirm);
  });
  await waitFor(() => expect(screen.getByTestId('user-actions-error')).toBeTruthy());
  expect(screen.getByText('You cannot delete yourself')).toBeTruthy();
});

it('role toggle PATCHes the flipped role and closes the sheet on success', async () => {
  let body: unknown = null;
  server.use(
    adminMe(),
    usersList(),
    http.patch('https://srv/api/users/2', async ({ request }) => {
      body = await request.json();
      return new HttpResponse(null, { status: 204 });
    }),
  );
  await openActions(2);
  await act(async () => {
    await fireEvent.press(screen.getByTestId('ua-role'));
  });
  await waitFor(() => expect(body).toEqual({ role: 'admin' }));
  await waitFor(() => expect(screen.queryByTestId('user-actions-sheet-2')).toBeNull());
});

it('disable toggle PATCHes disabled:true and closes the sheet on success', async () => {
  let body: unknown = null;
  server.use(
    adminMe(),
    usersList(),
    http.patch('https://srv/api/users/2', async ({ request }) => {
      body = await request.json();
      return new HttpResponse(null, { status: 204 });
    }),
  );
  await openActions(2);
  await act(async () => {
    await fireEvent.press(screen.getByTestId('ua-disabled'));
  });
  await waitFor(() => expect(body).toEqual({ disabled: true }));
  await waitFor(() => expect(screen.queryByTestId('user-actions-sheet-2')).toBeNull());
});

it('unlock sign-in POSTs to the unlock route and says the user can sign in again', async () => {
  let posted = 0;
  server.use(
    adminMe(),
    usersList(),
    http.post('https://srv/api/users/2/unlock-sign-in', () => {
      posted += 1;
      return HttpResponse.json({ ok: true, wasLocked: true });
    }),
  );
  await openActions(2);
  await act(async () => {
    await fireEvent.press(screen.getByTestId('ua-unlock'));
  });
  await waitFor(() => expect(posted).toBe(1));
  expect(await screen.findByTestId('user-actions-notice')).toBeTruthy();
  expect(screen.getByText('sofia can sign in again.')).toBeTruthy();
});

it('unlock sign-in says so when the account was not locked', async () => {
  server.use(
    adminMe(),
    usersList(),
    http.post('https://srv/api/users/2/unlock-sign-in', () =>
      HttpResponse.json({ ok: true, wasLocked: false }),
    ),
  );
  await openActions(2);
  await act(async () => {
    await fireEvent.press(screen.getByTestId('ua-unlock'));
  });
  expect(await screen.findByText('sofia was not locked out.')).toBeTruthy();
});

it.each(['oidc', 'forward_auth'])(
  'offers no reset password or unlock for a %s account (no local password)',
  async (source) => {
    server.use(
      adminMe(),
      http.get('https://srv/api/users', () =>
        HttpResponse.json({
          users: [
            {
              id: 2,
              username: 'sofia',
              email: 'sofia@example.com',
              role: 'user',
              source,
              disabled: false,
              createdAt: '2026-02-12T00:00:00Z',
              lastLoginAt: null,
            },
          ],
        }),
      ),
    );
    await openActions(2);
    expect(screen.queryByTestId('ua-reset')).toBeNull();
    expect(screen.queryByTestId('ua-unlock')).toBeNull();
    expect(screen.getByTestId('ua-role')).toBeTruthy();
  },
);

it('shows the email plainly in the actions sheet, with no "@" prefix', async () => {
  server.use(
    adminMe(),
    http.get('https://srv/api/users', () =>
      HttpResponse.json({
        users: [
          {
            id: 2,
            username: 'sofia@example.com',
            displayName: 'Sofia',
            email: null,
            role: 'user',
            source: 'local',
            disabled: false,
            createdAt: '2026-02-12T00:00:00Z',
            lastLoginAt: null,
          },
        ],
      }),
    ),
  );
  await openActions(2);
  const sheet = within(screen.getByTestId('user-actions-sheet-2'));
  expect(sheet.getByText('sofia@example.com')).toBeTruthy();
  expect(sheet.queryByText('@sofia@example.com')).toBeNull();
});

// --- ResetPasswordSheet ------------------------------------------------------

async function openReset(id: number) {
  await openActions(id);
  await act(async () => {
    await fireEvent.press(screen.getByTestId('ua-reset'));
  });
  await screen.findByTestId('reset-password-sheet');
}

it('iOS closes the actions before presenting the reset sheet', async () => {
  // iOS silently drops a modal presented while another is being dismissed.
  server.use(adminMe(), usersList());
  await openActions(2);
  await act(async () => {
    await fireEvent.press(screen.getByTestId('ua-reset'));
  });
  expect(screen.queryByTestId('reset-password-sheet')).toBeNull();
  await screen.findByTestId('reset-password-sheet');
});

it('the reset sheet says sessions are signed out but API keys are not revoked', async () => {
  server.use(adminMe(), usersList());
  await openReset(2);
  expect(screen.getByTestId('rp-revocation-note').props.children).toMatch(
    /signed out everywhere.*API keys are not revoked/s,
  );
});

const resetDone = () =>
  within(screen.getByTestId('reset-password-sheet')).getByTestId('sheet-done');

it('a too-short password blocks the POST and shows an error', async () => {
  let posted = false;
  server.use(
    adminMe(),
    usersList(),
    http.post('https://srv/api/users/2/reset-password', () => {
      posted = true;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  await openReset(2);
  await fireEvent.changeText(screen.getByTestId('rp-password'), 'short');
  await act(async () => {
    await fireEvent(screen.getByTestId('rp-password'), 'blur');
  });
  expect(screen.getByText('Password must be at least 8 characters')).toBeTruthy();
  await act(async () => {
    await fireEvent.press(resetDone());
  });
  expect(posted).toBe(false);
});

it('a valid password POSTs newPassword and mustChangePassword', async () => {
  let body: unknown = null;
  server.use(
    adminMe(),
    usersList(),
    http.post('https://srv/api/users/2/reset-password', async ({ request }) => {
      body = await request.json();
      return new HttpResponse(null, { status: 204 });
    }),
  );
  await openReset(2);
  await fireEvent.changeText(screen.getByTestId('rp-password'), 'password1');
  await act(async () => {
    await fireEvent.press(resetDone());
  });
  await waitFor(() => expect(body).toEqual({ newPassword: 'password1', mustChangePassword: true }));
});

it('the force-change switch can be turned off before resetting', async () => {
  let body: unknown = null;
  server.use(
    adminMe(),
    usersList(),
    http.post('https://srv/api/users/2/reset-password', async ({ request }) => {
      body = await request.json();
      return new HttpResponse(null, { status: 204 });
    }),
  );
  await openReset(2);
  await fireEvent.changeText(screen.getByTestId('rp-password'), 'password1');
  await act(async () => {
    await fireEvent.press(screen.getByTestId('rp-must'));
  });
  await act(async () => {
    await fireEvent.press(resetDone());
  });
  await waitFor(() =>
    expect(body).toEqual({ newPassword: 'password1', mustChangePassword: false }),
  );
});

const userRow = (over: Record<string, unknown>) => ({
  id: 2,
  username: 'sofia',
  role: 'user',
  source: 'local',
  disabled: false,
  ...over,
});

it('shows why your own account cannot be demoted, disabled or deleted; reset stays', async () => {
  server.use(
    adminMe(),
    http.get('https://srv/api/users', () =>
      HttpResponse.json({ users: [userRow({ id: 1, username: 'admin', role: 'admin' })] }),
    ),
  );
  await openActions(1);
  expect(screen.getByTestId('ua-reset').props.accessibilityState.disabled).toBe(false);
  for (const id of ['ua-role', 'ua-disabled', 'ua-delete']) {
    expect(screen.getByTestId(id).props.accessibilityState.disabled).toBe(true);
  }
  expect(screen.getAllByText("That's you").length).toBe(3);
});

it('locks the only active admin with a reason, and a second admin unlocks them', async () => {
  const users = [
    userRow({ id: 1, username: 'admin', role: 'admin' }),
    userRow({ id: 3, username: 'ana', role: 'admin', disabled: true }),
  ];
  server.use(
    http.get('https://srv/api/mobile/me', () =>
      HttpResponse.json({ id: 3, username: 'ana', email: null, displayName: null, role: 'admin' }),
    ),
    http.get('https://srv/api/users', () => HttpResponse.json({ users })),
  );
  await openActions(1);
  // Id 3 is a disabled admin, so id 1 is the last active admin.
  expect(screen.getAllByText('Only admin left').length).toBe(3);
  expect(screen.getByTestId('ua-role').props.accessibilityState.disabled).toBe(true);
});

it('does not lock an admin when another active admin exists', async () => {
  server.use(
    adminMe(),
    http.get('https://srv/api/users', () =>
      HttpResponse.json({
        users: [
          userRow({ id: 1, username: 'admin', role: 'admin' }),
          userRow({ id: 3, username: 'ana', role: 'admin' }),
        ],
      }),
    ),
  );
  await openActions(3);
  expect(screen.getByTestId('ua-role').props.accessibilityState.disabled).toBe(false);
  expect(screen.queryByText('Only admin left')).toBeNull();
});

// --- the list ----------------------------------------------------------------

it('lists users with Admin / Member badges, a You marker and the sign-in method', async () => {
  server.use(
    adminMe(),
    http.get('https://srv/api/users', () =>
      HttpResponse.json({
        users: [
          userRow({ id: 1, username: 'admin@home.lan', displayName: 'Paul', role: 'admin' }),
          userRow({
            id: 2,
            username: 'ana@home.lan',
            source: 'oidc',
            lastLoginAt: new Date(Date.now() - 2 * 3_600_000).toISOString(),
          }),
          userRow({ id: 3, username: 'mihai@home.lan', mustChangePassword: true }),
          userRow({ id: 4, username: 'guest@home.lan', disabled: true }),
        ],
      }),
    ),
  );
  await renderUsers();
  await screen.findByTestId('user-row-1');
  expect(within(screen.getByTestId('user-row-1')).getByText('Admin')).toBeTruthy();
  expect(within(screen.getByTestId('user-row-1')).getByText('You')).toBeTruthy();
  expect(within(screen.getByTestId('user-row-2')).getByText('Member')).toBeTruthy();
  expect(within(screen.getByTestId('user-row-2')).queryByText('You')).toBeNull();
  expect(
    within(screen.getByTestId('user-row-2')).getByText(/OpenID Connect · 2h ago/),
  ).toBeTruthy();
  expect(within(screen.getByTestId('user-row-3')).getByText('Must change password')).toBeTruthy();
  expect(within(screen.getByTestId('user-row-3')).getByText(/Password · Never/)).toBeTruthy();
  expect(within(screen.getByTestId('user-row-4')).getByText('Disabled')).toBeTruthy();
  expect(screen.queryByText('USER')).toBeNull();
});

it('Add user opens the create screen', async () => {
  server.use(adminMe(), usersList());
  await renderUsers();
  await act(async () => {
    await fireEvent.press(await screen.findByTestId('btn-add-user'));
  });
  expect(mockNavigate).toHaveBeenCalledWith('CreateUser');
});

it('a non-admin sees the administrator note, not the list or Add user', async () => {
  server.use(
    http.get('https://srv/api/mobile/me', () =>
      HttpResponse.json({ id: 2, username: 'sofia', email: null, displayName: null, role: 'user' }),
    ),
  );
  await renderUsers();
  expect(await screen.findByTestId('users-readonly-note')).toBeTruthy();
  expect(screen.queryByTestId('btn-add-user')).toBeNull();
});

it('a failed load offers a retry', async () => {
  server.use(
    adminMe(),
    http.get('https://srv/api/users', () => HttpResponse.json({}, { status: 500 })),
  );
  await renderUsers();
  expect(await screen.findByTestId('users-error')).toBeTruthy();
  expect(screen.getByTestId('users-retry')).toBeTruthy();
});
