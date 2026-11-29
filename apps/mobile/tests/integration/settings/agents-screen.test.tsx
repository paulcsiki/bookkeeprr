import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import { Agents } from '@/screens/settings/Agents';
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

const future = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
const AGENTS = [
  {
    id: 1,
    name: 'Claude',
    isManual: false,
    access: 'full',
    createdAt: new Date().toISOString(),
    expiresAt: future(60),
    lastUsedAt: new Date(Date.now() - 3_600_000).toISOString(),
  },
  {
    id: 2,
    name: 'Script via MCP',
    isManual: true,
    access: 'read',
    createdAt: new Date().toISOString(),
    expiresAt: future(5),
    lastUsedAt: null,
  },
];

function setup(list: unknown[] = AGENTS) {
  server.use(
    http.get('https://srv/api/auth/me/agents', () => HttpResponse.json({ agents: list })),
    http.get('https://srv/api/mcp/setup-info', () =>
      HttpResponse.json({ mcpUrl: 'https://srv/mcp', clients: [] }),
    ),
  );
}

beforeEach(() => {
  useToasts.setState({ toasts: [] });
  useConnectivity.setState({ deviceOnline: true, serverReachable: true });
});

it('shows the MCP address and the connected assistants with access and expiry', async () => {
  setup();
  await mountSettingsScreen(<Agents />);
  await waitFor(() => expect(screen.getByText('Claude')).toBeTruthy());
  expect(screen.getByText('https://srv/mcp')).toBeTruthy();
  expect(screen.getByText(/^Read and manage library · Used 1h ago · Expires /)).toBeTruthy();
  expect(screen.getByText(/^Read only · Never used · Expires /)).toBeTruthy();
  // Manual tokens are badged.
  expect(screen.getByText('Manual')).toBeTruthy();
});

it('shows an empty note when nothing is connected', async () => {
  setup([]);
  await mountSettingsScreen(<Agents />);
  await waitFor(() => expect(screen.getByTestId('agents-empty')).toBeTruthy());
  // The manual token action stays reachable.
  expect(screen.getByTestId('row-agent-manual-token')).toBeTruthy();
});

it('revoking asks first, then disconnects', async () => {
  setup();
  let deleted: string | null = null;
  server.use(
    http.delete('https://srv/api/auth/me/agents/:id', ({ params }) => {
      deleted = String(params.id);
      return HttpResponse.json({ ok: true });
    }),
  );
  await mountSettingsScreen(<Agents />);
  await waitFor(() => expect(screen.getByTestId('btn-revoke-agent-1')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('btn-revoke-agent-1'));
  expect(deleted).toBeNull();
  await fireEvent.press(screen.getByTestId('btn-revoke-agent-confirm'));
  await waitFor(() => expect(deleted).toBe('1'));
  await waitFor(() =>
    expect(useToasts.getState().toasts.map((x) => x.message)).toContain('Disconnected Claude'),
  );
});

it('creating a token by hand sends name, days and access, then reveals it once', async () => {
  setup([]);
  let body: unknown = null;
  server.use(
    http.post('https://srv/api/auth/me/agents/manual-token', async ({ request }) => {
      body = await request.json();
      return HttpResponse.json(
        { id: 9, token: 'bkm_secrettoken', expiresAt: future(90) },
        { status: 201 },
      );
    }),
  );
  await mountSettingsScreen(<Agents />);
  await waitFor(() => expect(screen.getByTestId('row-agent-manual-token')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('row-agent-manual-token'));
  await fireEvent.changeText(screen.getByTestId('agent-token-name'), 'Cron job');
  await fireEvent.press(screen.getByTestId('agent-token-access-full'));
  await fireEvent.press(screen.getByTestId('agent-token-days-90'));
  await fireEvent.press(screen.getByTestId('btn-create-agent-token'));
  await waitFor(() => expect(body).toEqual({ name: 'Cron job', days: 90, access: 'full' }));
  await waitFor(() => expect(screen.getByText('bkm_secrettoken')).toBeTruthy());
});

it('says the MCP address is unavailable when the lookup fails', async () => {
  server.use(
    http.get('https://srv/api/auth/me/agents', () => HttpResponse.json({ agents: [] })),
    http.get('https://srv/api/mcp/setup-info', () => HttpResponse.json({}, { status: 500 })),
  );
  await mountSettingsScreen(<Agents />);
  await waitFor(() => expect(screen.getByTestId('agents-mcp-unavailable')).toBeTruthy());
});

it('offline disables the by-hand token and shows the offline state', async () => {
  setup();
  useConnectivity.setState({ deviceOnline: false, serverReachable: false });
  await mountSettingsScreen(<Agents />);
  await waitFor(() => expect(screen.getByTestId('settings-offline-state')).toBeTruthy());
  expect(screen.getByTestId('row-agent-manual-token').props.accessibilityState.disabled).toBe(true);
});
