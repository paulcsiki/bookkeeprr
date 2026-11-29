// SP4 Task-4 sweep, batch 2: offline-gating for the Library / Access / System /
// App settings screens. Mirrors the proven harness from server-screens-offline:
// the on-mount data hooks are mocked (so no real request flips connectivity via
// the SP1 passive-reachability trap), connectivity is driven through the plain
// `useConnectivity.setState`, and the global setup defaults online. State-mutating
// interactions are wrapped in `act` so React flushes before assertions.

import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { useConnectivity } from '@/state/connectivityStore';
import { useToasts } from '@/state/toastStore';

jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return { ...actual, useNavigation: () => ({ goBack: jest.fn(), navigate: jest.fn() }) };
});

// UsersList reads useAuth (for the Gravatar identity); mock it so the online
// Users case renders without an AuthProvider wrapper.
jest.mock('@/auth/AuthContext', () => ({
  useAuth: () => ({
    state: { status: 'authenticated', creds: { serverUrl: 'https://srv', token: 't' } },
  }),
}));

// ── Users hooks ──
const mockUsersQ = jest.fn();
// ── CreateUser hook ──
const mockCreateUserAsync = jest.fn().mockResolvedValue(undefined);

jest.mock('@/api/hooks', () => ({
  useMe: () => ({ data: { role: 'admin' } }),
  useUsers: () => mockUsersQ(),
  useUpdateUser: () => ({ mutateAsync: jest.fn(), isPending: false }),
  useDeleteUser: () => ({ mutateAsync: jest.fn(), isPending: false }),
  useCreateUser: () => ({ mutateAsync: mockCreateUserAsync, isPending: false }),
}));

import Users from '@/screens/settings/Users';
import CreateUser from '@/screens/settings/CreateUser';

function setOffline() {
  useConnectivity.setState({ deviceOnline: false, serverReachable: false });
}

beforeEach(() => {
  mockCreateUserAsync.mockClear();
  useToasts.setState({ toasts: [] });
  mockUsersQ.mockReturnValue({ data: undefined, isLoading: true, isError: false });
});

describe('Users', () => {
  it('offline + no data: shows the offline state, not the Loading… spinner', async () => {
    setOffline();
    await render(
      <ThemeProvider>
        <Users />
      </ThemeProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('settings-offline-state')).toBeTruthy());
    expect(screen.queryByText('Loading…')).toBeNull();
  });

  it('online + data: the users list renders (no offline state)', async () => {
    // Empty list keeps the row renderer (which reads several UserRow fields) out
    // of the test surface; we only need the Add-user CTA + absence of offline.
    mockUsersQ.mockReturnValue({ data: { users: [] }, isLoading: false, isError: false });
    await render(
      <ThemeProvider>
        <Users />
      </ThemeProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('btn-add-user')).toBeTruthy());
    expect(screen.queryByTestId('settings-offline-state')).toBeNull();
  });
});

describe('CreateUser (pushed form)', () => {
  it('offline: submit is disabled and gated — the create mutation never fires', async () => {
    setOffline();
    await render(
      <ThemeProvider>
        <CreateUser />
      </ThemeProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('cu-username')).toBeTruthy());
    await act(async () => {
      await fireEvent.changeText(screen.getByTestId('cu-username'), 'newbie@example.com');
      await fireEvent.changeText(screen.getByTestId('cu-password'), 'longenough1');
    });
    const submit = screen.getByTestId('cu-submit');
    expect(submit.props.accessibilityState?.disabled).toBe(true);
    await act(async () => {
      await fireEvent.press(submit);
    });
    expect(mockCreateUserAsync).not.toHaveBeenCalled();
  });

  it('online: submit fires the create mutation (no regression)', async () => {
    await render(
      <ThemeProvider>
        <CreateUser />
      </ThemeProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('cu-username')).toBeTruthy());
    await act(async () => {
      await fireEvent.changeText(screen.getByTestId('cu-username'), 'newbie@example.com');
      await fireEvent.changeText(screen.getByTestId('cu-password'), 'longenough1');
    });
    await act(async () => {
      await fireEvent.press(screen.getByTestId('cu-submit'));
    });
    await waitFor(() => expect(mockCreateUserAsync).toHaveBeenCalledTimes(1));
  });
});
