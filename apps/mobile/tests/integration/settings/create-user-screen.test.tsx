import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import CreateUser from '@/screens/settings/CreateUser';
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

// Mutable nav/route handles so individual tests can assert against the mocked
// navigation methods (mirrors the EditIndexer screen-test harness).
const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
let mockRouteParams: Record<string, unknown> = {};

jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: mockNavigate,
      goBack: mockGoBack,
      reset: jest.fn(),
      replace: jest.fn(),
      push: jest.fn(),
      pop: jest.fn(),
      setOptions: jest.fn(),
      setParams: jest.fn(),
      getParent: jest.fn(() => ({ navigate: jest.fn(), goBack: jest.fn(), reset: jest.fn() })),
      addListener: jest.fn(() => () => undefined),
      removeListener: jest.fn(),
      isFocused: () => true,
    }),
    useRoute: () => ({ params: mockRouteParams, key: 'mock-route', name: 'CreateUser' }),
    useFocusEffect: (cb: () => void | (() => void)) => {
      cb();
    },
    useNavigationState: () => undefined,
    useIsFocused: () => true,
  };
});

const adminMe = () =>
  http.get('https://srv/api/mobile/me', () =>
    HttpResponse.json({ id: 1, username: 'admin', email: null, displayName: null, role: 'admin' }),
  );

function renderTree(node: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>{node}</QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

beforeEach(() => {
  mockNavigate.mockClear();
  mockGoBack.mockClear();
  mockRouteParams = {};
});

it('POSTs the entered body and pops back on success', async () => {
  let posted: unknown = null;
  server.use(
    http.post('https://srv/api/users', async ({ request }) => {
      posted = await request.json();
      return HttpResponse.json({ user: { id: 2, username: 'kib', role: 'user' } }, { status: 201 });
    }),
  );

  await act(async () => {
    await renderTree(<CreateUser />);
  });

  await waitFor(() => expect(screen.getByTestId('screen-create-user')).toBeTruthy());
  // A temporary password for someone else is not this phone's credential.
  expect(screen.getByTestId('cu-password').props.autoComplete).toBe('off');

  await act(async () => {
    await fireEvent.changeText(screen.getByTestId('cu-username'), 'kib@example.com');
    await fireEvent.changeText(screen.getByTestId('cu-password'), 'password1');
  });

  await act(async () => {
    await fireEvent.press(screen.getByTestId('cu-submit'));
  });

  await waitFor(() =>
    expect(posted).toMatchObject({
      username: 'kib@example.com',
      password: 'password1',
      role: 'user',
      mustChangePassword: true,
    }),
  );
  await waitFor(() => expect(mockGoBack).toHaveBeenCalled());
});

it('asks for an email: a bare name blocks the POST with an inline error', async () => {
  let posted = false;
  server.use(
    http.post('https://srv/api/users', () => {
      posted = true;
      return HttpResponse.json({ user: { id: 2 } }, { status: 201 });
    }),
  );

  await act(async () => {
    await renderTree(<CreateUser />);
  });
  await waitFor(() => expect(screen.getByTestId('screen-create-user')).toBeTruthy());
  expect(screen.getByText('Email')).toBeTruthy();
  expect(screen.queryByText('Username')).toBeNull();
  expect(screen.getByTestId('cu-username').props.maxLength).toBe(64);

  await act(async () => {
    await fireEvent.changeText(screen.getByTestId('cu-username'), 'kib');
    await fireEvent.changeText(screen.getByTestId('cu-password'), 'password1');
  });
  await act(async () => {
    await fireEvent.press(screen.getByTestId('cu-submit'));
  });

  expect(screen.getByText('Enter a valid email address.')).toBeTruthy();
  expect(posted).toBe(false);
  expect(mockGoBack).not.toHaveBeenCalled();
});

it('a too-short password blocks the POST and does not pop back', async () => {
  let posted = false;
  server.use(
    http.post('https://srv/api/users', () => {
      posted = true;
      return HttpResponse.json({ user: { id: 2 } }, { status: 201 });
    }),
  );

  await act(async () => {
    await renderTree(<CreateUser />);
  });

  await waitFor(() => expect(screen.getByTestId('screen-create-user')).toBeTruthy());

  await act(async () => {
    await fireEvent.changeText(screen.getByTestId('cu-username'), 'kib@example.com');
    await fireEvent.changeText(screen.getByTestId('cu-password'), 'short');
  });

  await act(async () => {
    await fireEvent.press(screen.getByTestId('cu-submit'));
  });

  expect(posted).toBe(false);
  expect(mockGoBack).not.toHaveBeenCalled();
});

it('shows the server 409 message inline and does not pop back', async () => {
  server.use(
    http.post('https://srv/api/users', () =>
      HttpResponse.json({ message: 'An account with this email already exists' }, { status: 409 }),
    ),
  );

  await act(async () => {
    await renderTree(<CreateUser />);
  });

  await waitFor(() => expect(screen.getByTestId('screen-create-user')).toBeTruthy());

  await act(async () => {
    await fireEvent.changeText(screen.getByTestId('cu-username'), 'admin@example.com');
    await fireEvent.changeText(screen.getByTestId('cu-password'), 'password1');
  });

  await act(async () => {
    await fireEvent.press(screen.getByTestId('cu-submit'));
  });

  await waitFor(() => expect(screen.getByTestId('create-user-error')).toBeTruthy());
  expect(screen.getByText('An account with this email already exists')).toBeTruthy();
  expect(mockGoBack).not.toHaveBeenCalled();
});

it('the Add user button on the Users screen navigates to CreateUser', async () => {
  server.use(
    await adminMe(),
    http.get('https://srv/api/users', () => HttpResponse.json({ users: [] })),
  );

  await act(async () => {
    await renderTree(<Users />);
  });

  await waitFor(() => expect(screen.getByTestId('btn-add-user')).toBeTruthy());

  await act(async () => {
    await fireEvent.press(screen.getByTestId('btn-add-user'));
  });

  expect(mockNavigate).toHaveBeenCalledWith('CreateUser');
});

it('sends the display name and the Admin role, and the switch can be turned off', async () => {
  let posted: unknown = null;
  server.use(
    http.post('https://srv/api/users', async ({ request }) => {
      posted = await request.json();
      return HttpResponse.json(
        { user: { id: 2, username: 'kib', role: 'admin' } },
        { status: 201 },
      );
    }),
  );
  await act(async () => {
    await renderTree(<CreateUser />);
  });
  await act(async () => {
    await fireEvent.changeText(screen.getByTestId('cu-username'), 'kib@example.com');
    await fireEvent.changeText(screen.getByTestId('cu-display-name'), '  Kib  ');
    await fireEvent.changeText(screen.getByTestId('cu-password'), 'password1');
    await fireEvent.press(screen.getByTestId('cu-role-admin'));
    await fireEvent.press(screen.getByTestId('cu-must'));
  });
  await act(async () => {
    await fireEvent.press(screen.getByTestId('cu-submit'));
  });
  await waitFor(() =>
    expect(posted).toEqual({
      username: 'kib@example.com',
      password: 'password1',
      role: 'admin',
      mustChangePassword: false,
      displayName: 'Kib',
    }),
  );
});

it('labels the roles Member and Admin, never "user"', async () => {
  await act(async () => {
    await renderTree(<CreateUser />);
  });
  expect(screen.getByText('Member')).toBeTruthy();
  expect(screen.getByText('Admin')).toBeTruthy();
  expect(screen.queryByText('Standard user')).toBeNull();
});

it('Generate fills in a strong password and shows it so it can be shared', async () => {
  await act(async () => {
    await renderTree(<CreateUser />);
  });
  expect(screen.queryByTestId('cu-generated')).toBeNull();
  await act(async () => {
    await fireEvent.press(screen.getByTestId('cu-generate'));
  });
  const box = screen.getByTestId('cu-generated');
  const pw = screen.getByTestId('cu-password').props.value as string;
  expect(pw).toMatch(/^[a-zA-Z2-9]{14}$/);
  expect(within(box).getByText(pw)).toBeTruthy();
  // Typing your own password hides the generated one again.
  await act(async () => {
    await fireEvent.changeText(screen.getByTestId('cu-password'), 'my-own-password');
  });
  expect(screen.queryByTestId('cu-generated')).toBeNull();
});
