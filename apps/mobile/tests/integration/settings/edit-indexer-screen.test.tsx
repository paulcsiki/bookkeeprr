import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import EditIndexer from '@/screens/settings/EditIndexer';
import type { IndexerView } from '@/api/schemas';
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
const mockGoBack = jest.fn();
let mockRouteParams: { indexerId?: number } = {};
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({ goBack: mockGoBack, navigate: jest.fn() }),
  useRoute: () => ({ params: mockRouteParams, key: 'k', name: 'EditIndexer' }),
}));

beforeEach(() => {
  expect(MOCK_CREDS.serverUrl).toBe('https://srv');
  mockGoBack.mockClear();
  mockRouteParams = {};
  useToasts.setState({ toasts: [] });
  useConnectivity.setState({ deviceOnline: true, serverReachable: true });
  server.use(
    http.get('https://srv/api/mobile/me', () =>
      HttpResponse.json({
        id: 1,
        username: 'a@b.co',
        email: null,
        displayName: null,
        role: 'admin',
      }),
    ),
  );
});

function indexer(over: Partial<IndexerView> & { cfg: Record<string, unknown> }): IndexerView {
  const { cfg, ...rest } = over;
  return {
    id: 3,
    kind: 'torznab',
    name: 'Existing TZ',
    baseUrl: 'https://tz.example',
    enabled: true,
    configJson: JSON.stringify({
      queryTemplate: '{title}',
      contentTypes: ['ebook'],
      categoryByContentType: { ebook: '7020' },
      pollIntervalSeconds: 900,
      ...cfg,
    }),
    lastRssAt: null,
    lastSearchAt: null,
    ...rest,
  };
}
const serve = (list: IndexerView[]) =>
  server.use(http.get('https://srv/api/indexers', () => HttpResponse.json({ indexers: list })));

async function mountCreate() {
  await mountSettingsScreen(<EditIndexer />);
  await waitFor(() => expect(screen.getByTestId('ei-name')).toBeTruthy());
}

it('creates a torznab indexer, switched off, with the right body', async () => {
  let body: Record<string, unknown> | null = null;
  server.use(
    http.post('https://srv/api/indexers', async ({ request }) => {
      body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ id: 9 }, { status: 201 });
    }),
  );
  await mountCreate();
  expect(screen.getByText(/New indexers start off/)).toBeTruthy();
  await fireEvent.changeText(screen.getByTestId('ei-name'), 'My Torznab');
  await fireEvent.changeText(screen.getByTestId('ei-baseurl'), 'https://torznab.example');
  await fireEvent.press(screen.getByTestId('ei-ct-ebook'));
  await fireEvent.changeText(screen.getByTestId('ei-apikey-input'), 'secret-key');
  await fireEvent.changeText(screen.getByTestId('ei-cat-ebook'), '7020, 8000');
  await fireEvent.changeText(screen.getByTestId('ei-poll-input'), '20');
  await fireEvent.press(screen.getByTestId('ei-save'));
  await waitFor(() => expect(body).not.toBeNull());
  expect(body).toMatchObject({
    kind: 'torznab',
    name: 'My Torznab',
    baseUrl: 'https://torznab.example',
    enabled: false,
  });
  const cfg = (body as unknown as { configJson: Record<string, unknown> }).configJson;
  expect(cfg).toMatchObject({
    kind: 'torznab',
    apiKey: 'secret-key',
    contentTypes: ['ebook'],
    categoryByContentType: { ebook: '7020, 8000' },
    pollIntervalSeconds: 1200,
  });
  await waitFor(() => expect(mockGoBack).toHaveBeenCalled());
});

it('the Add button waits for a name and a URL', async () => {
  await mountCreate();
  expect(screen.getByTestId('ei-save').props.accessibilityState.disabled).toBe(true);
  await fireEvent.changeText(screen.getByTestId('ei-name'), 'X');
  await fireEvent.changeText(screen.getByTestId('ei-baseurl'), 'https://x');
  expect(screen.getByTestId('ei-save').props.accessibilityState.disabled).toBe(false);
});

it('blocks a torznab indexer without an API key', async () => {
  let posted = false;
  server.use(
    http.post('https://srv/api/indexers', () => {
      posted = true;
      return HttpResponse.json({ id: 9 }, { status: 201 });
    }),
  );
  await mountCreate();
  await fireEvent.changeText(screen.getByTestId('ei-name'), 'No Key');
  await fireEvent.changeText(screen.getByTestId('ei-baseurl'), 'https://torznab.example');
  await fireEvent.press(screen.getByTestId('ei-save'));
  await waitFor(() => expect(screen.getByTestId('ei-error')).toBeTruthy());
  expect(screen.getByText(/API key is required for a Torznab indexer/)).toBeTruthy();
  expect(posted).toBe(false);
  expect(mockGoBack).not.toHaveBeenCalled();
});

it('Fetch capabilities offers the discovered categories as chips', async () => {
  server.use(
    http.post('https://srv/api/indexers/torznab/caps', () =>
      HttpResponse.json({
        categories: [
          {
            id: '7000',
            name: 'Books',
            subcats: [
              { id: '7020', name: 'EBook' },
              { id: '7030', name: 'Comics' },
            ],
          },
        ],
      }),
    ),
  );
  await mountCreate();
  await fireEvent.changeText(screen.getByTestId('ei-baseurl'), 'https://torznab.example');
  await fireEvent.press(screen.getByTestId('ei-ct-ebook'));
  await fireEvent.press(screen.getByTestId('ei-fetch-caps'));
  await waitFor(() => expect(screen.getByTestId('ei-cat-ebook-7000')).toBeTruthy());
  expect(screen.getByTestId('ei-cat-ebook-7020')).toBeTruthy();
  expect(screen.getByText(/Books \/ EBook/)).toBeTruthy();
  expect(screen.getByText('Capabilities loaded')).toBeTruthy();
});

it('Nyaa starts with manga and comics and picks a category per type', async () => {
  let body: Record<string, unknown> | null = null;
  server.use(
    http.post('https://srv/api/indexers', async ({ request }) => {
      body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ id: 9 }, { status: 201 });
    }),
  );
  await mountCreate();
  await fireEvent.press(screen.getByTestId('ei-kind-nyaa'));
  expect(screen.getByText('Nyaa needs no credentials.')).toBeTruthy();
  await fireEvent.changeText(screen.getByTestId('ei-name'), 'Nyaa');
  await fireEvent.changeText(screen.getByTestId('ei-baseurl'), 'https://nyaa.si');
  await fireEvent.press(screen.getByTestId('ei-cat-comic-3_3'));
  await fireEvent.press(screen.getByTestId('ei-save'));
  await waitFor(() => expect(body).not.toBeNull());
  const cfg = (body as unknown as { configJson: Record<string, unknown> }).configJson;
  expect(cfg.categoryByContentType).toEqual({ manga: '3_1', comic: '3_3' });
});

it('a new indexer with no content type warns it is never searched', async () => {
  await mountCreate();
  expect(screen.getByTestId('ei-no-types')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('ei-ct-manga'));
  expect(screen.queryByTestId('ei-no-types')).toBeNull();
});

it('editing keeps a stored key: blank key is sent as the keep signal', async () => {
  mockRouteParams = { indexerId: 3 };
  serve([indexer({ secretStored: true, cfg: { kind: 'torznab', apiKey: '' } })]);
  let patch: { name?: string; configJson?: Record<string, unknown> } | null = null;
  server.use(
    http.patch('https://srv/api/indexers/:id', async ({ request }) => {
      patch = (await request.json()) as typeof patch;
      return HttpResponse.json({ ok: true });
    }),
  );
  await mountSettingsScreen(<EditIndexer />);
  await waitFor(() => expect(screen.getByTestId('ei-name').props.value).toBe('Existing TZ'));
  expect(screen.getByTestId('ei-apikey-stored')).toBeTruthy();
  expect(screen.queryByTestId('save-bar')).toBeNull();
  await fireEvent.changeText(screen.getByTestId('ei-name'), 'Renamed TZ');
  await fireEvent.press(screen.getByTestId('save-bar-save'));
  await waitFor(() => expect(patch).not.toBeNull());
  expect(patch!.name).toBe('Renamed TZ');
  expect(patch!.configJson).toMatchObject({
    kind: 'torznab',
    apiKey: '',
    pollIntervalSeconds: 900,
  });
  await waitFor(() => expect(mockGoBack).toHaveBeenCalled());
});

it('discarding restores the saved values', async () => {
  mockRouteParams = { indexerId: 3 };
  serve([indexer({ cfg: { kind: 'torznab', apiKey: '' } })]);
  await mountSettingsScreen(<EditIndexer />);
  await waitFor(() => expect(screen.getByTestId('ei-name').props.value).toBe('Existing TZ'));
  await fireEvent.changeText(screen.getByTestId('ei-name'), 'Changed');
  await fireEvent.press(screen.getByTestId('save-bar-discard'));
  expect(screen.getByTestId('ei-name').props.value).toBe('Existing TZ');
});

it('a Prowlarr-managed indexer hides credentials but keeps types and categories editable', async () => {
  mockRouteParams = { indexerId: 3 };
  serve([indexer({ cfg: { kind: 'torznab', apiKey: '', prowlarrIndexerId: 7 } })]);
  await mountSettingsScreen(<EditIndexer />);
  await waitFor(() => expect(screen.getByText(/Managed by Prowlarr/)).toBeTruthy());
  expect(screen.getByText(/Your changes to content types, categories/)).toBeTruthy();
  expect(screen.queryByTestId('ei-card-credentials')).toBeNull();
  // Sync keeps the admin's content types and categories, so they stay editable.
  expect(screen.getByTestId('ei-ct-manga')).toBeTruthy();
  expect(screen.getByTestId('ei-query')).toBeTruthy();
  expect(screen.getByTestId('ei-poll')).toBeTruthy();
});

it('shows the interval in minutes and saves it in seconds', async () => {
  mockRouteParams = { indexerId: 3 };
  serve([indexer({ cfg: { kind: 'torznab', apiKey: '', pollIntervalSeconds: 1800 } })]);
  let patch: { configJson?: Record<string, unknown> } | null = null;
  server.use(
    http.patch('https://srv/api/indexers/:id', async ({ request }) => {
      patch = (await request.json()) as typeof patch;
      return HttpResponse.json({ ok: true });
    }),
  );
  await mountSettingsScreen(<EditIndexer />);
  await waitFor(() => expect(screen.getByTestId('ei-poll-input').props.value).toBe('30'));
  await fireEvent.press(screen.getByTestId('ei-poll-inc'));
  expect(screen.getByTestId('ei-poll-input').props.value).toBe('35');
  await fireEvent.press(screen.getByTestId('save-bar-save'));
  await waitFor(() => expect(patch).not.toBeNull());
  expect(patch!.configJson!.pollIntervalSeconds).toBe(2100);
});

it('creates a MAM indexer with its URL, session and numeric category', async () => {
  let body: Record<string, unknown> | null = null;
  server.use(
    http.post('https://srv/api/indexers', async ({ request }) => {
      body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ id: 10 }, { status: 201 });
    }),
  );
  await mountCreate();
  await fireEvent.press(screen.getByTestId('ei-kind-mam'));
  expect(screen.getByTestId('ei-baseurl').props.value).toBe('https://www.myanonamouse.net');
  expect(screen.getByText(/same IP as your torrent client/)).toBeTruthy();
  await fireEvent.changeText(screen.getByTestId('ei-name'), 'My MAM');
  await fireEvent.changeText(screen.getByTestId('ei-mamid-input'), 'mam-session');
  await fireEvent.changeText(screen.getByTestId('ei-proxyurl'), ' http://gluetun:8888 ');
  await fireEvent.changeText(screen.getByTestId('ei-cat-ebook'), '14');
  await fireEvent.press(screen.getByTestId('ei-save'));
  await waitFor(() => expect(body).not.toBeNull());
  expect(body).toMatchObject({ kind: 'mam', name: 'My MAM', enabled: false });
  const cfg = (body as unknown as { configJson: Record<string, unknown> }).configJson;
  expect(cfg).toMatchObject({
    kind: 'mam',
    mamId: 'mam-session',
    proxyUrl: 'http://gluetun:8888',
    contentTypes: ['ebook', 'audiobook'],
  });
  expect((cfg.categoryByContentType as Record<string, number>).ebook).toBe(14);
});

it('blocks a MAM indexer without its session', async () => {
  let posted = false;
  server.use(
    http.post('https://srv/api/indexers', () => {
      posted = true;
      return HttpResponse.json({ id: 10 }, { status: 201 });
    }),
  );
  await mountCreate();
  await fireEvent.press(screen.getByTestId('ei-kind-mam'));
  await fireEvent.changeText(screen.getByTestId('ei-name'), 'No ID MAM');
  await fireEvent.press(screen.getByTestId('ei-save'));
  await waitFor(() => expect(screen.getByTestId('ei-error')).toBeTruthy());
  expect(screen.getByText(/mam_id session is required/)).toBeTruthy();
  expect(posted).toBe(false);
});

it('creates a FileList indexer with username and passkey', async () => {
  let body: Record<string, unknown> | null = null;
  server.use(
    http.post('https://srv/api/indexers', async ({ request }) => {
      body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ id: 11 }, { status: 201 });
    }),
  );
  await mountCreate();
  await fireEvent.press(screen.getByTestId('ei-kind-filelist'));
  await fireEvent.changeText(screen.getByTestId('ei-name'), 'FL');
  await fireEvent.changeText(screen.getByTestId('ei-baseurl'), 'https://filelist.example');
  await fireEvent.changeText(screen.getByTestId('ei-username'), 'paul');
  await fireEvent.changeText(screen.getByTestId('ei-passkey-input'), 'pk');
  await fireEvent.press(screen.getByTestId('ei-save'));
  await waitFor(() => expect(body).not.toBeNull());
  expect((body as unknown as { configJson: Record<string, unknown> }).configJson).toMatchObject({
    kind: 'filelist',
    username: 'paul',
    passkey: 'pk',
  });
});

it('a refused save shows the server message and stays', async () => {
  server.use(
    http.post('https://srv/api/indexers', () =>
      HttpResponse.json({ error: 'URL already used' }, { status: 409 }),
    ),
  );
  await mountCreate();
  await fireEvent.press(screen.getByTestId('ei-kind-nyaa'));
  await fireEvent.changeText(screen.getByTestId('ei-name'), 'Nyaa');
  await fireEvent.changeText(screen.getByTestId('ei-baseurl'), 'https://nyaa.si');
  await fireEvent.press(screen.getByTestId('ei-save'));
  await waitFor(() => expect(screen.getByText('URL already used')).toBeTruthy());
  expect(mockGoBack).not.toHaveBeenCalled();
});

it('delete asks first, then removes the indexer', async () => {
  mockRouteParams = { indexerId: 3 };
  serve([indexer({ cfg: { kind: 'torznab', apiKey: '' } })]);
  let deleted: string | null = null;
  server.use(
    http.delete('https://srv/api/indexers/:id', ({ params }) => {
      deleted = String(params.id);
      return HttpResponse.json({ ok: true });
    }),
  );
  await mountSettingsScreen(<EditIndexer />);
  await waitFor(() => expect(screen.getByTestId('ei-delete')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('ei-delete'));
  expect(deleted).toBeNull();
  expect(screen.getByText('Delete Existing TZ?')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('ei-delete-confirm'));
  await waitFor(() => expect(deleted).toBe('3'));
  await waitFor(() => expect(mockGoBack).toHaveBeenCalled());
});

it('says when the indexer no longer exists', async () => {
  mockRouteParams = { indexerId: 99 };
  serve([]);
  await mountSettingsScreen(<EditIndexer />);
  await waitFor(() => expect(screen.getByTestId('edit-indexer-missing')).toBeTruthy());
});

it('a failed load offers a retry', async () => {
  mockRouteParams = { indexerId: 3 };
  server.use(http.get('https://srv/api/indexers', () => HttpResponse.json({}, { status: 500 })));
  await mountSettingsScreen(<EditIndexer />);
  await waitFor(() => expect(screen.getByTestId('edit-indexer-load-error')).toBeTruthy());
  expect(screen.getByTestId('edit-indexer-retry')).toBeTruthy();
});
