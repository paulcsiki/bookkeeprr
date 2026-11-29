import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { delay, http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import Indexers from '@/screens/settings/Indexers';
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
const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({ goBack: mockGoBack, navigate: mockNavigate }),
}));

const me = (role: 'admin' | 'user' = 'admin') =>
  http.get('https://srv/api/mobile/me', () =>
    HttpResponse.json({ id: 1, username: 'a@b.co', email: null, displayName: null, role }),
  );

const cfg = (extra: Record<string, unknown>) =>
  JSON.stringify({
    queryTemplate: '{title}',
    contentTypes: ['manga'],
    categoryByContentType: {},
    pollIntervalSeconds: 900,
    ...extra,
  });

const INDEXERS = [
  {
    id: 1,
    kind: 'nyaa',
    name: 'Nyaa',
    baseUrl: 'https://nyaa.si',
    enabled: true,
    configJson: cfg({ kind: 'nyaa', contentTypes: ['manga', 'comic'] }),
    lastRssAt: new Date(Date.now() - 5 * 60_000).toISOString(),
    lastSearchAt: null,
  },
  {
    id: 2,
    kind: 'torznab',
    name: 'My Torznab',
    baseUrl: 'https://tz.example',
    enabled: false,
    configJson: cfg({ kind: 'torznab', apiKey: '', contentTypes: ['ebook'] }),
    lastRssAt: null,
    lastSearchAt: null,
  },
  {
    id: 3,
    kind: 'torznab',
    name: 'AnimeTosho',
    baseUrl: 'http://prowlarr:9696/3/api',
    enabled: true,
    configJson: cfg({ kind: 'torznab', apiKey: '', prowlarrIndexerId: 3 }),
    lastRssAt: null,
    lastSearchAt: null,
  },
  {
    id: 4,
    kind: 'mam',
    name: 'MyAnonaMouse',
    baseUrl: 'https://www.myanonamouse.net',
    enabled: true,
    configJson: cfg({ kind: 'mam', mamId: '', proxyUrl: '', searchIn: ['title'] }),
    lastRssAt: null,
    lastSearchAt: null,
  },
];

function api(list: unknown[] = INDEXERS, prowlarr = { url: '', apiKey: '' }) {
  server.use(
    http.get('https://srv/api/indexers', () => HttpResponse.json({ indexers: list })),
    http.get('https://srv/api/settings/prowlarr', () => HttpResponse.json(prowlarr)),
  );
}

beforeEach(() => {
  expect(MOCK_CREDS.serverUrl).toBe('https://srv');
  mockNavigate.mockClear();
  useToasts.setState({ toasts: [] });
  useConnectivity.setState({ deviceOnline: true, serverReachable: true });
  server.use(me());
});

it('lists indexers with kind, last poll and the on count', async () => {
  api();
  await mountSettingsScreen(<Indexers />);
  await waitFor(() => expect(screen.getByTestId('indexer-row-1')).toBeTruthy());
  expect(screen.getAllByText('Nyaa').length).toBeGreaterThan(0);
  expect(screen.getByText('polled 5m ago')).toBeTruthy();
  expect(screen.getAllByText('never polled')).toHaveLength(2);
  expect(screen.getByText('manual only')).toBeTruthy();
  expect(screen.getByText('via Prowlarr')).toBeTruthy();
  expect(screen.getByText('3 of 4 on')).toBeTruthy();
});

it('filters by switch state and by text, and says when nothing matches', async () => {
  api();
  await mountSettingsScreen(<Indexers />);
  await waitFor(() => expect(screen.getByTestId('indexer-row-1')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('indexers-filter-off'));
  expect(screen.queryByTestId('indexer-row-1')).toBeNull();
  expect(screen.getByTestId('indexer-row-2')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('indexers-filter-all'));
  await fireEvent.changeText(screen.getByTestId('indexer-filter'), 'anime');
  expect(screen.getByTestId('indexer-row-3')).toBeTruthy();
  expect(screen.queryByTestId('indexer-row-1')).toBeNull();
  await fireEvent.changeText(screen.getByTestId('indexer-filter'), 'zzz');
  expect(screen.getByText('No indexers match.')).toBeTruthy();
});

it('shows the empty state when there are no indexers', async () => {
  api([]);
  await mountSettingsScreen(<Indexers />);
  await waitFor(() => expect(screen.getByTestId('indexers-empty')).toBeTruthy());
  expect(screen.getByText(/sync them from Prowlarr/)).toBeTruthy();
});

it('the switch PATCHes enabled and says so', async () => {
  api();
  let body: unknown = null;
  let id: string | undefined;
  server.use(
    http.patch('https://srv/api/indexers/:id', async ({ request, params }) => {
      body = await request.json();
      id = params.id as string;
      return HttpResponse.json({ ok: true });
    }),
  );
  await mountSettingsScreen(<Indexers />);
  await waitFor(() => expect(screen.getByTestId('indexer-enabled-1')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('indexer-enabled-1'));
  await waitFor(() => expect(body).toEqual({ enabled: false }));
  expect(id).toBe('1');
  await waitFor(() =>
    expect(useToasts.getState().toasts.map((x) => x.message)).toContain('Nyaa off'),
  );
});

it('opens an indexer and adds a new one', async () => {
  api();
  await mountSettingsScreen(<Indexers />);
  await waitFor(() => expect(screen.getByTestId('indexer-row-2')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('indexer-row-2'));
  expect(mockNavigate).toHaveBeenCalledWith('EditIndexer', { indexerId: 2 });
  await fireEvent.press(screen.getByTestId('indexer-add'));
  expect(mockNavigate).toHaveBeenCalledWith('EditIndexer', {});
});

it('Prowlarr: the stored key stays hidden, Save appears once edited and keeps the key', async () => {
  api([], { url: 'http://prowlarr:9696', apiKey: '****' });
  let put: unknown = null;
  server.use(
    http.put('https://srv/api/settings/prowlarr', async ({ request }) => {
      put = await request.json();
      return HttpResponse.json({ ok: true });
    }),
  );
  await mountSettingsScreen(<Indexers />);
  await waitFor(() => expect(screen.getByTestId('prowlarr-url')).toBeTruthy());
  expect(screen.getByTestId('prowlarr-url').props.value).toBe('http://prowlarr:9696');
  expect(screen.getByTestId('prowlarr-apikey-stored')).toBeTruthy();
  expect(screen.queryByTestId('prowlarr-save')).toBeNull();
  await fireEvent.changeText(screen.getByTestId('prowlarr-url'), 'http://updated:9696');
  await fireEvent.press(screen.getByTestId('prowlarr-save'));
  await waitFor(() => expect(put).toEqual({ url: 'http://updated:9696', apiKey: '' }));
});

it('Prowlarr: Sync now shows what changed, Test shows the result', async () => {
  api([], { url: 'http://prowlarr:9696', apiKey: '****' });
  server.use(
    http.post('https://srv/api/indexers/prowlarr/sync', () =>
      HttpResponse.json({ added: 2, updated: 1, disabled: 3 }),
    ),
    http.post('https://srv/api/indexers/prowlarr/test', () => HttpResponse.json({ ok: true })),
  );
  await mountSettingsScreen(<Indexers />);
  await waitFor(() => expect(screen.getByTestId('prowlarr-sync')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('prowlarr-sync'));
  await waitFor(() => expect(screen.getByText('Added 2 · updated 1 · disabled 3')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('prowlarr-test'));
  await waitFor(() => expect(screen.getByTestId('prowlarr-test-ok')).toBeTruthy());
  expect(screen.getByText('Connected')).toBeTruthy();
});

it('Prowlarr: a failed test says so', async () => {
  api([], { url: 'http://prowlarr:9696', apiKey: '****' });
  server.use(
    http.post('https://srv/api/indexers/prowlarr/test', () =>
      HttpResponse.json({ error: 'nope' }, { status: 502 }),
    ),
  );
  await mountSettingsScreen(<Indexers />);
  await waitFor(() => expect(screen.getByTestId('prowlarr-test')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('prowlarr-test'));
  await waitFor(() => expect(screen.getByTestId('prowlarr-test-fail')).toBeTruthy());
  expect(screen.getByText('Not reachable')).toBeTruthy();
});

it('members get a note, no list', async () => {
  server.use(me('user'));
  api();
  await mountSettingsScreen(<Indexers />);
  await waitFor(() => expect(screen.getByTestId('indexers-readonly-note')).toBeTruthy());
  expect(screen.queryByTestId('indexer-add')).toBeNull();
});

it('a failed load offers a retry', async () => {
  server.use(http.get('https://srv/api/indexers', () => HttpResponse.json({}, { status: 500 })));
  await mountSettingsScreen(<Indexers />);
  await waitFor(() => expect(screen.getByTestId('indexers-error')).toBeTruthy());
  expect(screen.getByTestId('indexers-retry')).toBeTruthy();
});

it('offline with nothing loaded shows the offline state', async () => {
  // A paused query offline never answers: model it as a request that hangs.
  server.use(
    http.get('https://srv/api/mobile/me', async () => {
      await delay('infinite');
      return HttpResponse.json({});
    }),
  );
  useConnectivity.setState({ deviceOnline: false, serverReachable: true });
  await mountSettingsScreen(<Indexers />);
  await waitFor(() => expect(screen.getByTestId('settings-offline-state')).toBeTruthy());
});
