import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { delay, http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import MetadataSources from '@/screens/settings/MetadataSources';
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
let mockRouteParams: { provider?: string } | undefined;
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({ goBack: jest.fn(), navigate: jest.fn() }),
  useRoute: () => ({ params: mockRouteParams, key: 'k', name: 'MetadataSources' }),
}));

const me = (role: 'admin' | 'user' = 'admin') =>
  http.get('https://srv/api/mobile/me', () =>
    HttpResponse.json({ id: 1, username: 'a@b.co', email: null, displayName: null, role }),
  );

const PROVIDERS = {
  anilist: true,
  mal: true,
  mangadex: true,
  comicvine: true,
  openlibrary: true,
  audnex: true,
  novelupdates: true,
};

type Seed = {
  providers?: Record<string, boolean>;
  mal?: string;
  comicvine?: string;
  googlebooks?: string;
  nyt?: string;
  flare?: string;
  trending?: 'anilist' | 'mal';
};
const saved: Record<string, unknown> = {};

function serve(seed: Seed = {}) {
  for (const k of Object.keys(saved)) delete saved[k];
  const put = (name: string, path: string) =>
    http.put(`https://srv${path}`, async ({ request }) => {
      saved[name] = await request.json();
      return HttpResponse.json({ ok: true });
    });
  server.use(
    http.get('https://srv/api/settings/search-providers', () =>
      HttpResponse.json(seed.providers ?? PROVIDERS),
    ),
    http.get('https://srv/api/settings/mal', () => HttpResponse.json({ clientId: seed.mal ?? '' })),
    http.get('https://srv/api/settings/comicvine', () =>
      HttpResponse.json({ apiKey: seed.comicvine ?? '' }),
    ),
    http.get('https://srv/api/settings/googlebooks', () =>
      HttpResponse.json({ apiKey: seed.googlebooks ?? '' }),
    ),
    http.get('https://srv/api/settings/nyt', () => HttpResponse.json({ apiKey: seed.nyt ?? '' })),
    http.get('https://srv/api/settings/flaresolverr', () =>
      HttpResponse.json({ url: seed.flare ?? '' }),
    ),
    http.get('https://srv/api/settings/discover', () =>
      HttpResponse.json({ trendingSource: seed.trending ?? 'anilist' }),
    ),
    put('providers', '/api/settings/search-providers'),
    put('mal', '/api/settings/mal'),
    put('comicvine', '/api/settings/comicvine'),
    put('googlebooks', '/api/settings/googlebooks'),
    put('nyt', '/api/settings/nyt'),
    put('flare', '/api/settings/flaresolverr'),
    put('discover', '/api/settings/discover'),
  );
}

async function mount() {
  await mountSettingsScreen(<MetadataSources />);
  await waitFor(() => expect(screen.getByTestId('meta-list')).toBeTruthy());
}
const toasts = () => useToasts.getState().toasts.map((x) => x.message);

beforeEach(() => {
  expect(MOCK_CREDS.serverUrl).toBe('https://srv');
  mockRouteParams = undefined;
  useToasts.setState({ toasts: [] });
  useConnectivity.setState({ deviceOnline: true, serverReachable: true });
  server.use(me());
});

it('lists the nine sources with their status and how many need attention', async () => {
  serve();
  await mount();
  for (const id of [
    'anilist',
    'mal',
    'mangadex',
    'comicvine',
    'openlibrary',
    'googlebooks',
    'audnex',
    'nyt',
    'novelupdates',
  ]) {
    expect(screen.getByTestId(`meta-row-${id}`)).toBeTruthy();
  }
  expect(screen.getByTestId('meta-status-anilist')).toHaveTextContent('Ready');
  expect(screen.getByTestId('meta-status-mal')).toHaveTextContent('Needs client ID');
  expect(screen.getByTestId('meta-status-comicvine')).toHaveTextContent('Needs key');
  expect(screen.getByTestId('meta-status-googlebooks')).toHaveTextContent('No key');
  expect(screen.getByTestId('meta-status-novelupdates')).toHaveTextContent('Needs FlareSolverr');
  expect(screen.getByTestId('meta-attention')).toHaveTextContent('3 need attention');
});

it('says all ready when keys and FlareSolverr are set', async () => {
  serve({ mal: '****', comicvine: '****', flare: 'http://flaresolverr:8191' });
  await mount();
  expect(screen.getByTestId('meta-attention')).toHaveTextContent('All ready');
});

it('has a switch for the seven providers only', async () => {
  serve();
  await mount();
  expect(screen.getByTestId('sp-anilist')).toBeTruthy();
  expect(screen.getByTestId('sp-novelupdates')).toBeTruthy();
  expect(screen.queryByTestId('sp-googlebooks')).toBeNull();
  expect(screen.queryByTestId('sp-nyt')).toBeNull();
});

it('a switch marks the source Off and saves the whole providers object', async () => {
  serve();
  await mount();
  await fireEvent.press(screen.getByTestId('sp-mangadex'));
  expect(screen.getByTestId('meta-status-mangadex')).toHaveTextContent('Off');
  await fireEvent.press(screen.getByTestId('save-bar-save'));
  await waitFor(() => expect(saved.providers).toEqual({ ...PROVIDERS, mangadex: false }));
  await waitFor(() => expect(toasts()).toContain('Saved'));
  expect(Object.keys(saved)).toEqual(['providers']);
  await waitFor(() => expect(screen.queryByTestId('save-bar')).toBeNull());
});

it('Configure opens the key panel with its help; a stored key stays hidden', async () => {
  serve({ comicvine: '****' });
  await mount();
  expect(screen.queryByTestId('meta-panel-comicvine')).toBeNull();
  await fireEvent.press(screen.getByTestId('meta-row-comicvine'));
  expect(screen.getByTestId('meta-panel-comicvine')).toBeTruthy();
  expect(screen.getByTestId('meta-key-comicvine-stored')).toBeTruthy();
  expect(screen.getByText(/comicvine.gamespot.com\/api/)).toBeTruthy();
  await fireEvent.press(screen.getByTestId('meta-row-comicvine'));
  expect(screen.queryByTestId('meta-panel-comicvine')).toBeNull();
});

it('opens the source named by the route', async () => {
  mockRouteParams = { provider: 'comicvine' };
  serve();
  await mount();
  expect(screen.getByTestId('meta-panel-comicvine')).toBeTruthy();
});

it('keyless rows are not expandable', async () => {
  serve();
  await mount();
  await fireEvent.press(screen.getByTestId('meta-row-anilist'));
  expect(screen.queryByTestId('meta-panel-anilist')).toBeNull();
  expect(screen.getAllByText('Configure')).toHaveLength(5); // the keyed rows
});

it('saving a typed key writes only that source', async () => {
  serve();
  await mount();
  await fireEvent.press(screen.getByTestId('meta-row-comicvine'));
  await fireEvent.changeText(screen.getByTestId('meta-key-comicvine-input'), ' abc123 ');
  await fireEvent.press(screen.getByTestId('save-bar-save'));
  await waitFor(() => expect(saved.comicvine).toEqual({ apiKey: 'abc123' }));
  expect(Object.keys(saved)).toEqual(['comicvine']);
});

it('MyAnimeList saves its client id under clientId', async () => {
  serve();
  await mount();
  await fireEvent.press(screen.getByTestId('meta-row-mal'));
  await fireEvent.changeText(screen.getByTestId('meta-key-mal-input'), 'cid');
  await fireEvent.press(screen.getByTestId('save-bar-save'));
  await waitFor(() => expect(saved.mal).toEqual({ clientId: 'cid' }));
});

it('a key test sends the typed key and reports the result', async () => {
  serve();
  let body: unknown = null;
  server.use(
    http.post('https://srv/api/comicvine/test-connection', async ({ request }) => {
      body = await request.json();
      return HttpResponse.json({ ok: true });
    }),
  );
  await mount();
  await fireEvent.press(screen.getByTestId('meta-row-comicvine'));
  await fireEvent.changeText(screen.getByTestId('meta-key-comicvine-input'), 'typed');
  await fireEvent.press(screen.getByTestId('meta-test-comicvine'));
  await waitFor(() => expect(screen.getByTestId('meta-test-comicvine-ok')).toBeTruthy());
  expect(body).toEqual({ apiKey: 'typed' });
  expect(screen.getByText('ComicVine answered')).toBeTruthy();
});

it('a key test failure shows the server message', async () => {
  serve({ nyt: '****' });
  server.use(
    http.post('https://srv/api/settings/nyt/test', () =>
      HttpResponse.json({ ok: false, error: '401 Invalid key' }, { status: 502 }),
    ),
  );
  await mount();
  await fireEvent.press(screen.getByTestId('meta-row-nyt'));
  await fireEvent.press(screen.getByTestId('meta-test-nyt'));
  await waitFor(() => expect(screen.getByTestId('meta-test-nyt-fail')).toBeTruthy());
  expect(screen.getByText('401 Invalid key')).toBeTruthy();
});

it('Google Books has no Test button', async () => {
  serve();
  await mount();
  await fireEvent.press(screen.getByTestId('meta-row-googlebooks'));
  expect(screen.getByTestId('meta-key-googlebooks-input')).toBeTruthy();
  expect(screen.queryByTestId('meta-test-googlebooks')).toBeNull();
});

it('FlareSolverr saves its URL and tests the typed one', async () => {
  serve();
  let tested: unknown = null;
  server.use(
    http.post('https://srv/api/settings/flaresolverr/test', async ({ request }) => {
      tested = await request.json();
      return HttpResponse.json({ ok: true });
    }),
  );
  await mount();
  await fireEvent.changeText(screen.getByTestId('fs-url'), ' http://flaresolverr:8191 ');
  await fireEvent.press(screen.getByTestId('fs-test'));
  await waitFor(() => expect(screen.getByTestId('fs-test-ok')).toBeTruthy());
  expect(tested).toEqual({ url: 'http://flaresolverr:8191' });
  await fireEvent.press(screen.getByTestId('save-bar-save'));
  await waitFor(() => expect(saved.flare).toEqual({ url: 'http://flaresolverr:8191' }));
  await waitFor(() =>
    expect(screen.getByTestId('meta-status-novelupdates')).toHaveTextContent('Ready'),
  );
});

it('Discover trending: MAL is blocked without a client id, then saves', async () => {
  serve();
  await mount();
  expect(screen.getByTestId('discover-src-mal').props.accessibilityState.disabled).toBe(true);
  expect(screen.getByText('Needs a MyAnimeList client ID.')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('meta-configure-mal'));
  expect(screen.getByTestId('meta-panel-mal')).toBeTruthy();
});

it('Discover trending saves the chosen source when MAL is set up', async () => {
  serve({ mal: '****' });
  await mount();
  expect(screen.queryByTestId('meta-configure-mal')).toBeNull();
  await fireEvent.press(screen.getByTestId('discover-src-mal'));
  await fireEvent.press(screen.getByTestId('save-bar-save'));
  await waitFor(() => expect(saved.discover).toEqual({ trendingSource: 'mal' }));
});

it('discarding restores the saved state', async () => {
  serve();
  await mount();
  await fireEvent.press(screen.getByTestId('sp-anilist'));
  expect(screen.getByTestId('meta-status-anilist')).toHaveTextContent('Off');
  await fireEvent.press(screen.getByTestId('save-bar-discard'));
  expect(screen.getByTestId('meta-status-anilist')).toHaveTextContent('Ready');
  expect(screen.queryByTestId('save-bar')).toBeNull();
});

it('a failure on one source keeps that edit, saves the rest and names the source', async () => {
  serve();
  server.use(
    http.put('https://srv/api/settings/comicvine', () =>
      HttpResponse.json({ error: 'Invalid key format' }, { status: 400 }),
    ),
  );
  await mount();
  await fireEvent.press(screen.getByTestId('sp-mangadex'));
  await fireEvent.press(screen.getByTestId('meta-row-comicvine'));
  await fireEvent.changeText(screen.getByTestId('meta-key-comicvine-input'), 'bad');
  await fireEvent.changeText(screen.getByTestId('fs-url'), 'http://fs:8191');
  await fireEvent.press(screen.getByTestId('save-bar-save'));
  await waitFor(() => expect(toasts()).toContain('ComicVine: Invalid key format'));
  // Search providers went through first; the key and what came after stay unsaved.
  expect(saved.providers).toEqual({ ...PROVIDERS, mangadex: false });
  expect(saved.flare).toBeUndefined();
  expect(screen.getByTestId('save-bar')).toBeTruthy();
  expect(screen.getByTestId('meta-key-comicvine-input').props.value).toBe('\u2022\u2022\u2022');
  expect(screen.getByTestId('fs-url').props.value).toBe('http://fs:8191');
});

it('members get a note and no list', async () => {
  server.use(me('user'));
  serve();
  await mountSettingsScreen(<MetadataSources />);
  await waitFor(() => expect(screen.getByTestId('metadata-readonly-note')).toBeTruthy());
  expect(screen.queryByTestId('meta-list')).toBeNull();
});

it('a failed load offers a retry', async () => {
  serve();
  server.use(
    http.get('https://srv/api/settings/flaresolverr', () => HttpResponse.json({}, { status: 500 })),
  );
  await mountSettingsScreen(<MetadataSources />);
  await waitFor(() => expect(screen.getByTestId('metadata-error')).toBeTruthy());
  expect(screen.getByTestId('metadata-retry')).toBeTruthy();
});

it('offline with nothing loaded shows the offline state', async () => {
  server.use(
    http.get('https://srv/api/mobile/me', async () => {
      await delay('infinite');
      return HttpResponse.json({});
    }),
  );
  useConnectivity.setState({ deviceOnline: false, serverReachable: true });
  await mountSettingsScreen(<MetadataSources />);
  await waitFor(() => expect(screen.getByTestId('settings-offline-state')).toBeTruthy());
});
