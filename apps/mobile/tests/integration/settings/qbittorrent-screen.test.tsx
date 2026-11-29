import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { delay, http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import DownloadClients from '@/screens/settings/QBittorrent';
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
const mockDispatch = jest.fn();
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({
    goBack: jest.fn(),
    navigate: mockNavigate,
    getParent: () => ({ dispatch: mockDispatch }),
  }),
}));

const me = (role: 'admin' | 'user' = 'admin') =>
  http.get('https://srv/api/mobile/me', () =>
    HttpResponse.json({ id: 1, username: 'a@b.co', email: null, displayName: null, role }),
  );

const TC = {
  kind: 'qbittorrent',
  qbittorrent: {
    host: 'qbt.local',
    port: 8080,
    username: 'admin',
    password: '****',
    useHttps: false,
  },
  rtorrent: { url: '', username: '', password: '' },
  downloadDir: '',
  pathMappings: [] as { remote: string; local: string }[],
  leftoverCount: 0,
};
const SUWA = {
  enabled: true,
  baseUrl: 'http://suwayomi:4567',
  authMode: 'basic',
  username: 'paul',
  password: '****',
  preferredSources: [
    { id: '1', name: 'MangaDex' },
    { id: '2', name: 'Comick' },
  ],
  maxEnqueuePerSeriesPerCycle: 5,
  maxConcurrentDownloads: 3,
};
const SOURCES = [
  { id: '1', displayName: 'MangaDex', lang: 'en', isNsfw: false },
  { id: '2', displayName: 'Comick', lang: 'en', isNsfw: false },
  { id: '3', displayName: 'Asura Scans', lang: 'en', isNsfw: true },
];

const puts: { tc?: Record<string, unknown>; suwa?: unknown } = {};
function serve(over: { tc?: object; suwa?: object; links?: unknown[] } = {}) {
  delete puts.tc;
  delete puts.suwa;
  server.use(
    http.get('https://srv/api/settings/torrent-client', () =>
      HttpResponse.json({ ...TC, ...over.tc }),
    ),
    http.get('https://srv/api/settings/suwayomi', () =>
      HttpResponse.json({ ...SUWA, ...over.suwa }),
    ),
    http.get('https://srv/api/settings/suwayomi/sources', () =>
      HttpResponse.json({ sources: SOURCES }),
    ),
    http.get('https://srv/api/suwayomi/links', () =>
      HttpResponse.json({ links: over.links ?? [] }),
    ),
    http.put('https://srv/api/settings/torrent-client', async ({ request }) => {
      puts.tc = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ ok: true, cleared: 0, clearErrors: [] });
    }),
    http.put('https://srv/api/settings/suwayomi', async ({ request }) => {
      puts.suwa = await request.json();
      return HttpResponse.json({ ok: true, proposeJobId: null });
    }),
  );
}
async function mount(opts: { field?: string } = {}) {
  await mountSettingsScreen(<DownloadClients />);
  await waitFor(() => expect(screen.getByTestId(opts.field ?? 'qbt-host')).toBeTruthy());
}
const toasts = () => useToasts.getState().toasts.map((x) => x.message);

beforeEach(() => {
  expect(MOCK_CREDS.serverUrl).toBe('https://srv');
  mockNavigate.mockClear();
  mockDispatch.mockClear();
  useToasts.setState({ toasts: [] });
  useConnectivity.setState({ deviceOnline: true, serverReachable: true });
  server.use(me());
});

describe('Torrent client', () => {
  const press = async (id: string) => {
    await fireEvent.press(screen.getByTestId(id));
  };
  const save = () => press('save-bar-save');
  const baseBody = {
    kind: 'qbittorrent',
    qbittorrent: {
      host: 'qbt.local',
      port: 8080,
      username: 'admin',
      password: '',
      useHttps: false,
    },
    rtorrent: { url: '', username: '', password: '' },
    downloadDir: '',
    pathMappings: [],
  };

  it('seeds the qBittorrent fields and hides the stored password', async () => {
    serve();
    await mount();
    expect(screen.getByTestId('tc-kind-qbittorrent').props.accessibilityState.checked).toBe(true);
    expect(screen.getByTestId('qbt-host').props.value).toBe('qbt.local');
    expect(screen.getByTestId('qbt-port').props.value).toBe('8080');
    expect(screen.getByTestId('qbt-username').props.value).toBe('admin');
    expect(screen.getByTestId('qbt-password-stored')).toBeTruthy();
    expect(screen.getByText('qBittorrent active')).toBeTruthy();
    expect(screen.queryByTestId('rt-url')).toBeNull();
    expect(screen.queryByTestId('save-bar')).toBeNull();
  });

  it('saving sends the whole config with the edited host and a blank password', async () => {
    serve();
    await mount();
    await fireEvent.changeText(screen.getByTestId('qbt-host'), 'newhost');
    await save();
    await waitFor(() =>
      expect(puts.tc).toEqual({
        ...baseBody,
        qbittorrent: { ...baseBody.qbittorrent, host: 'newhost' },
      }),
    );
    // Only the torrent client changed: Suwayomi is not written.
    expect(puts.suwa).toBeUndefined();
    await waitFor(() => expect(toasts()).toContain('Saved'));
  });

  it('a replaced password is sent', async () => {
    serve();
    await mount();
    await press('qbt-password-replace');
    await fireEvent.changeText(screen.getByTestId('qbt-password-input'), 'new-pw');
    await save();
    await waitFor(() =>
      expect((puts.tc as { qbittorrent: object }).qbittorrent).toMatchObject({
        password: 'new-pw',
      }),
    );
  });

  it('warns that moving the host clears the saved password', async () => {
    serve();
    await mount();
    await fireEvent.changeText(screen.getByTestId('qbt-host'), 'other-host');
    expect(
      screen.getByText(/Changing the host, port or HTTPS clears the saved password/),
    ).toBeTruthy();
  });

  it('an out-of-range port blocks the save and says why', async () => {
    serve();
    await mount();
    await fireEvent.changeText(screen.getByTestId('qbt-port'), '70000');
    expect(screen.getAllByText('Enter a port from 1 to 65535').length).toBeGreaterThan(0);
    expect(screen.getByTestId('save-bar-save').props.accessibilityState.disabled).toBe(true);
    expect(puts.tc).toBeUndefined();
  });

  it('a host with credentials in it is refused before saving', async () => {
    serve();
    await mount();
    await fireEvent.changeText(screen.getByTestId('qbt-host'), 'user:pw@host');
    expect(screen.getByText('Enter the host only, without a user name')).toBeTruthy();
    expect(screen.getByTestId('save-bar-save').props.accessibilityState.disabled).toBe(true);
  });

  it('Test connection posts the form and shows the client version, then the server error', async () => {
    serve();
    const bodies: Record<string, unknown>[] = [];
    server.use(
      http.post('https://srv/api/torrent-client/test', async ({ request }) => {
        bodies.push((await request.json()) as Record<string, unknown>);
        return bodies.length === 1
          ? HttpResponse.json({ ok: true, version: 'qBittorrent v5.0.2' })
          : HttpResponse.json({ ok: false, error: 'ECONNREFUSED' }, { status: 502 });
      }),
    );
    await mount();
    await press('tc-test');
    await waitFor(() => expect(screen.getByTestId('tc-test-ok')).toBeTruthy());
    expect(screen.getByText('Connected · qBittorrent v5.0.2')).toBeTruthy();
    expect(bodies[0]).toEqual({
      kind: 'qbittorrent',
      host: 'qbt.local',
      port: 8080,
      username: 'admin',
      password: '',
      useHttps: false,
    });
    await press('tc-test');
    await waitFor(() => expect(screen.getByTestId('tc-test-fail')).toBeTruthy());
    expect(screen.getByText('ECONNREFUSED')).toBeTruthy();
  });

  it('switching to rTorrent shows its fields and needs a valid URL', async () => {
    serve();
    await mount();
    await press('tc-kind-rtorrent');
    expect(screen.queryByTestId('qbt-host')).toBeNull();
    expect(screen.getByTestId('rt-url')).toBeTruthy();
    expect(screen.getByText('Enter the rTorrent XML-RPC URL')).toBeTruthy();
    expect(screen.getByTestId('save-bar-save').props.accessibilityState.disabled).toBe(true);

    await fireEvent.changeText(screen.getByTestId('rt-url'), 'rtorrent:8000/RPC2');
    expect(screen.getByText('Use an http(s) URL without a user name in it.')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('rt-url'), 'http://rtorrent:8000/RPC2');
    await fireEvent.changeText(screen.getByTestId('rt-username'), 'rt');
    await save();
    await waitFor(() =>
      expect(puts.tc).toEqual({
        ...baseBody,
        kind: 'rtorrent',
        rtorrent: { url: 'http://rtorrent:8000/RPC2', username: 'rt', password: '' },
      }),
    );
  });

  it('Test connection for rTorrent posts the XML-RPC fields', async () => {
    serve({
      tc: {
        kind: 'rtorrent',
        rtorrent: { url: 'http://rtorrent:8000/RPC2', username: '', password: '****' },
      },
    });
    let body: Record<string, unknown> | null = null;
    server.use(
      http.post('https://srv/api/torrent-client/test', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ ok: true, version: 'rTorrent 0.9.8' });
      }),
    );
    await mount({ field: 'rt-url' });
    expect(screen.getByText('rTorrent active')).toBeTruthy();
    await press('tc-test');
    await waitFor(() => expect(screen.getByText('Connected · rTorrent 0.9.8')).toBeTruthy());
    expect(body).toEqual({
      kind: 'rtorrent',
      url: 'http://rtorrent:8000/RPC2',
      username: '',
      password: '',
    });
  });

  it('None hides the connection and path mappings and saves a null kind', async () => {
    serve();
    await mount();
    await press('tc-kind-none');
    expect(screen.queryByTestId('qbt-host')).toBeNull();
    expect(screen.queryByTestId('tc-maps')).toBeNull();
    expect(screen.queryByTestId('tc-test')).toBeNull();
    await save();
    await waitFor(() => expect((puts.tc as { kind: unknown }).kind).toBeNull());
  });

  it('saves the download directory', async () => {
    serve();
    await mount();
    await fireEvent.changeText(screen.getByTestId('tc-download-dir'), ' /downloads/incoming ');
    await save();
    await waitFor(() =>
      expect((puts.tc as { downloadDir: string }).downloadDir).toBe('/downloads/incoming'),
    );
  });

  describe('path mappings', () => {
    it('adds a mapping in the sheet and saves it', async () => {
      serve();
      await mount();
      await press('tc-map-add');
      await waitFor(() => expect(screen.getByTestId('tc-map-remote')).toBeTruthy());
      await fireEvent.changeText(screen.getByTestId('tc-map-remote'), '/data/torrents');
      await fireEvent.changeText(screen.getByTestId('tc-map-local'), '/media/downloads');
      await press('sheet-done');
      expect(screen.getByTestId('tc-map-0')).toHaveTextContent(/\/data\/torrents/);
      expect(screen.getByTestId('tc-map-0')).toHaveTextContent(/-> \/media\/downloads/);
      await save();
      await waitFor(() =>
        expect((puts.tc as { pathMappings: unknown }).pathMappings).toEqual([
          { remote: '/data/torrents', local: '/media/downloads' },
        ]),
      );
    });

    it('a relative path keeps Done off and says why', async () => {
      serve();
      await mount();
      await press('tc-map-add');
      await waitFor(() => expect(screen.getByTestId('tc-map-remote')).toBeTruthy());
      await fireEvent.changeText(screen.getByTestId('tc-map-remote'), 'data/torrents');
      await fireEvent.changeText(screen.getByTestId('tc-map-local'), '/media/downloads');
      expect(screen.getByText('Must be an absolute path.')).toBeTruthy();
      expect(screen.getByTestId('sheet-done').props.accessibilityState.disabled).toBe(true);
    });

    it('edits and removes an existing mapping', async () => {
      serve({
        tc: {
          pathMappings: [
            { remote: '/data/a', local: '/media/a' },
            { remote: '/data/b', local: '/media/b' },
          ],
        },
      });
      await mount();
      await press('tc-map-0');
      await waitFor(() => expect(screen.getByTestId('tc-map-remove')).toBeTruthy());
      await press('tc-map-remove');
      expect(screen.queryByTestId('tc-map-1')).toBeNull();
      expect(screen.getByTestId('tc-map-0')).toHaveTextContent(/\/data\/b/);
      await save();
      await waitFor(() =>
        expect((puts.tc as { pathMappings: unknown }).pathMappings).toEqual([
          { remote: '/data/b', local: '/media/b' },
        ]),
      );
    });

    it('Check path shows where it maps and whether it exists', async () => {
      serve({ tc: { pathMappings: [{ remote: '/data/torrents', local: '/media/downloads' }] } });
      let body: Record<string, unknown> | null = null;
      server.use(
        http.post('https://srv/api/torrent-client/test-path', async ({ request }) => {
          body = (await request.json()) as Record<string, unknown>;
          return HttpResponse.json({ mapped: '/media/downloads/Berserk', exists: false });
        }),
      );
      await mount();
      await fireEvent.changeText(screen.getByTestId('tc-probe'), '/data/torrents/Berserk');
      await press('tc-probe-run');
      await waitFor(() => expect(screen.getByTestId('tc-probe-result')).toBeTruthy());
      expect(body).toEqual({
        path: '/data/torrents/Berserk',
        pathMappings: [{ remote: '/data/torrents', local: '/media/downloads' }],
      });
      expect(screen.getByText('/media/downloads/Berserk')).toBeTruthy();
      expect(screen.getByText('Not found on this server')).toBeTruthy();
    });
  });

  describe('switching client', () => {
    const conflict = (reason: 'active' | 'leftovers', count: number) =>
      http.put('https://srv/api/settings/torrent-client', async ({ request }) => {
        puts.tc = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ reason, count, message: `${count} torrents` }, { status: 409 });
      });

    it('torrents still downloading block the switch with a link to Activity', async () => {
      serve();
      server.use(conflict('active', 2));
      await mount();
      await press('tc-kind-rtorrent');
      await fireEvent.changeText(screen.getByTestId('rt-url'), 'http://rtorrent:8000/RPC2');
      await save();
      await waitFor(() => expect(screen.getByTestId('tc-blocked')).toBeTruthy());
      expect(screen.getByTestId('tc-blocked')).toHaveTextContent(
        /2 torrents are still downloading in qBittorrent - wait for them to finish or remove them\./,
      );
      // Still unsaved.
      expect(screen.getByTestId('save-bar')).toBeTruthy();
      await press('tc-blocked-action');
      expect(mockDispatch).toHaveBeenCalledTimes(1);
    });

    it('leftover torrents ask first, then the switch repeats with the confirmation', async () => {
      serve();
      server.use(
        http.get('https://srv/api/settings/storage', () =>
          HttpResponse.json({
            contentTypePaths: {},
            torrentCleanup: { mode: 'never', deleteFiles: true },
            imageCache: { enabled: false, dir: '' },
          }),
        ),
      );
      const puts2: Record<string, unknown>[] = [];
      server.use(
        http.put('https://srv/api/settings/torrent-client', async ({ request }) => {
          const body = (await request.json()) as Record<string, unknown>;
          puts2.push(body);
          return body.confirmClearOld === true
            ? HttpResponse.json({ ok: true, cleared: 3, clearErrors: [] })
            : HttpResponse.json({ reason: 'leftovers', count: 3, message: 'x' }, { status: 409 });
        }),
      );
      await mount();
      await press('tc-kind-rtorrent');
      await fireEvent.changeText(screen.getByTestId('rt-url'), 'http://rtorrent:8000/RPC2');
      await save();

      await waitFor(() => expect(screen.getByTestId('tc-confirm-switch')).toBeTruthy());
      expect(
        screen.getByText(
          "This removes the 3 torrents bookkeeprr added to qBittorrent. Your library files aren't affected.",
        ),
      ).toBeTruthy();
      expect(screen.getByText('Switch to rTorrent?')).toBeTruthy();
      // The data choice follows the Storage cleanup policy.
      await waitFor(() =>
        expect(screen.getByTestId('tc-confirm-delete-data').props.accessibilityState.checked).toBe(
          true,
        ),
      );
      await press('tc-confirm-delete-data');
      await press('tc-confirm-switch');

      await waitFor(() => expect(puts2).toHaveLength(2));
      expect(puts2[1]).toMatchObject({
        kind: 'rtorrent',
        confirmClearOld: true,
        deleteOldData: false,
      });
      await waitFor(() => expect(toasts()).toContain('Download client saved'));
      await waitFor(() => expect(screen.queryByTestId('save-bar')).toBeNull());
    });

    it('turning the client off asks the same question', async () => {
      serve();
      server.use(conflict('leftovers', 1));
      await mount();
      await press('tc-kind-none');
      await save();
      await waitFor(() => expect(screen.getByTestId('tc-confirm-switch')).toBeTruthy());
      expect(screen.getByText('Stop using qBittorrent?')).toBeTruthy();
      expect(screen.getByText(/This removes the 1 torrent bookkeeprr added/)).toBeTruthy();
    });
  });

  it('a refused save shows the server message and keeps the edits', async () => {
    serve();
    server.use(
      http.put('https://srv/api/settings/torrent-client', () =>
        HttpResponse.json({ error: 'host must not contain credentials' }, { status: 400 }),
      ),
    );
    await mount();
    await fireEvent.changeText(screen.getByTestId('qbt-host'), 'newhost');
    await save();
    await waitFor(() => expect(toasts()).toContain('host must not contain credentials'));
    expect(screen.getByTestId('save-bar')).toBeTruthy();
    expect(screen.getByTestId('qbt-host').props.value).toBe('newhost');
  });
});

describe('Suwayomi', () => {
  it('shows the connection, sign-in, sources and limits', async () => {
    serve();
    await mount();
    expect(screen.getByTestId('suwa-url').props.value).toBe('http://suwayomi:4567');
    expect(screen.getByTestId('suwa-username').props.value).toBe('paul');
    expect(screen.getByTestId('suwa-password-stored')).toBeTruthy();
    expect(screen.getByTestId('suwa-per-input').props.value).toBe('5');
    expect(screen.getByTestId('suwa-parallel-input').props.value).toBe('3');
    await waitFor(() => expect(screen.getByTestId('src-row-1')).toBeTruthy());
    expect(screen.getByTestId('src-row-3')).toBeTruthy();
    expect(screen.getByText('NSFW')).toBeTruthy();
  });

  it('off hides the settings, keeps them and saves the switch', async () => {
    serve();
    await mount();
    await fireEvent(screen.getByTestId('suwa-enabled'), 'press');
    expect(screen.queryByTestId('suwa-url')).toBeNull();
    expect(screen.getByText('Off: settings are kept but not used.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('save-bar-save'));
    await waitFor(() => expect(puts.suwa).toMatchObject({ enabled: false, baseUrl: SUWA.baseUrl }));
    expect(puts.tc).toBeUndefined();
  });

  it('saves the full replace with a blank password and the limits', async () => {
    serve();
    await mount();
    await fireEvent.press(screen.getByTestId('suwa-per-inc'));
    await fireEvent.press(screen.getByTestId('save-bar-save'));
    await waitFor(() =>
      expect(puts.suwa).toEqual({
        enabled: true,
        baseUrl: 'http://suwayomi:4567',
        authMode: 'basic',
        username: 'paul',
        password: '',
        preferredSources: SUWA.preferredSources,
        maxEnqueuePerSeriesPerCycle: 6,
        maxConcurrentDownloads: 3,
      }),
    );
  });

  it('None sign-in hides the credentials and sends them blank', async () => {
    serve();
    await mount();
    await fireEvent.press(screen.getByTestId('suwa-auth-none'));
    expect(screen.queryByTestId('suwa-username')).toBeNull();
    await fireEvent.press(screen.getByTestId('save-bar-save'));
    await waitFor(() =>
      expect(puts.suwa).toMatchObject({ authMode: 'none', username: '', password: '' }),
    );
  });

  it('a new server address asks for the password again', async () => {
    serve();
    await mount();
    await fireEvent.changeText(screen.getByTestId('suwa-url'), 'http://other:4567');
    expect(screen.getByTestId('suwa-password-input')).toBeTruthy();
    expect(screen.getByText('A new server address needs the password again.')).toBeTruthy();
  });

  it('reorders and switches sources', async () => {
    serve();
    await mount();
    await waitFor(() => expect(screen.getByTestId('src-down-1')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('src-down-1'));
    await fireEvent.press(screen.getByTestId('src-on-3'));
    await fireEvent.press(screen.getByTestId('src-on-2'));
    await fireEvent.press(screen.getByTestId('save-bar-save'));
    await waitFor(() =>
      expect(puts.suwa).toMatchObject({
        preferredSources: [
          { id: '1', name: 'MangaDex' },
          { id: '3', name: 'Asura Scans' },
        ],
      }),
    );
  });

  it('Test connection shows the version, source count and the CBZ warning', async () => {
    serve();
    let body: unknown = null;
    server.use(
      http.post('https://srv/api/settings/suwayomi/test', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({
          ok: true,
          version: 'v2.4',
          sourceCount: 48,
          downloadAsCbz: false,
          warning: 'enable-download-as-cbz',
        });
      }),
    );
    await mount();
    await fireEvent.press(screen.getByTestId('suwa-test'));
    await waitFor(() => expect(screen.getByTestId('suwa-test-ok')).toBeTruthy());
    expect(screen.getByText('Connected: Suwayomi v2.4, 48 sources')).toBeTruthy();
    expect(screen.getByTestId('suwa-cbz-warning')).toBeTruthy();
    // The stored password is left out so the server uses it.
    expect(body).toEqual({ baseUrl: 'http://suwayomi:4567', authMode: 'basic', username: 'paul' });
  });

  it('a failed Suwayomi test shows the reason', async () => {
    serve();
    server.use(
      http.post('https://srv/api/settings/suwayomi/test', () =>
        HttpResponse.json({ ok: false, error: '401 Unauthorized' }, { status: 502 }),
      ),
    );
    await mount();
    await fireEvent.press(screen.getByTestId('suwa-test'));
    await waitFor(() => expect(screen.getByTestId('suwa-test-fail')).toBeTruthy());
    expect(screen.getByText('401 Unauthorized')).toBeTruthy();
  });

  it('sources without a saved URL ask for one', async () => {
    serve({ suwa: { baseUrl: '', enabled: true, authMode: 'none', password: '' } });
    await mount();
    expect(screen.getByText('Save a server URL to choose sources.')).toBeTruthy();
  });

  it('the Series links row shows how many need review and opens the page', async () => {
    serve({
      links: [{ id: 1, seriesId: 1, status: 'proposed' }],
    });
    // The list route returns the same rows for each status; only the count matters here.
    server.use(
      http.get('https://srv/api/suwayomi/links', ({ request }) => {
        const status = new URL(request.url).searchParams.get('status');
        const row = {
          id: 1,
          seriesId: 1,
          sourceId: '1',
          sourceName: 'MangaDex',
          mangaId: 5,
          mangaTitle: 'X',
          chapterCount: 1,
          status,
          score: 0.9,
          brokenReason: null,
          lastCheckedAt: null,
          series: {
            id: 1,
            title: 'X',
            contentType: 'manga',
            granularity: 'chapter',
            coverUrl: null,
          },
          needsGranularityChoice: false,
          matchReason: null,
        };
        return HttpResponse.json({ links: status === 'proposed' ? [row, { ...row, id: 2 }] : [] });
      }),
    );
    await mount();
    await waitFor(() =>
      expect(screen.getByTestId('suwa-links-badge')).toHaveTextContent('2 to review'),
    );
    await fireEvent.press(screen.getByTestId('suwa-links'));
    expect(mockNavigate).toHaveBeenCalledWith('SuwayomiLinks');
  });

  it('an invalid Suwayomi save names Suwayomi and keeps the edits', async () => {
    serve();
    server.use(
      http.put('https://srv/api/settings/suwayomi', () =>
        HttpResponse.json({ error: 'baseUrl must be an http(s) URL' }, { status: 400 }),
      ),
    );
    await mount();
    await fireEvent.changeText(screen.getByTestId('suwa-url'), 'ftp://x');
    await fireEvent.press(screen.getByTestId('save-bar-save'));
    await waitFor(() => expect(toasts()).toContain('Suwayomi: baseUrl must be an http(s) URL'));
    expect(screen.getByTestId('suwa-url').props.value).toBe('ftp://x');
  });
});

it('discarding restores both cards', async () => {
  serve();
  await mount();
  await fireEvent.changeText(screen.getByTestId('qbt-host'), 'other');
  await fireEvent.changeText(screen.getByTestId('suwa-url'), 'http://x:1');
  await fireEvent.press(screen.getByTestId('save-bar-discard'));
  expect(screen.getByTestId('qbt-host').props.value).toBe('qbt.local');
  expect(screen.getByTestId('suwa-url').props.value).toBe('http://suwayomi:4567');
});

it('members get a note and no form', async () => {
  server.use(me('user'));
  serve();
  await mountSettingsScreen(<DownloadClients />);
  await waitFor(() => expect(screen.getByTestId('qbt-readonly-note')).toBeTruthy());
  expect(screen.queryByTestId('qbt-card')).toBeNull();
});

it('a failed load offers a retry', async () => {
  serve();
  server.use(
    http.get('https://srv/api/settings/torrent-client', () =>
      HttpResponse.json({}, { status: 500 }),
    ),
  );
  await mountSettingsScreen(<DownloadClients />);
  await waitFor(() => expect(screen.getByTestId('qbt-error')).toBeTruthy());
  expect(screen.getByTestId('qbt-retry')).toBeTruthy();
});

it('offline with nothing loaded shows the offline state', async () => {
  server.use(
    http.get('https://srv/api/mobile/me', async () => {
      await delay('infinite');
      return HttpResponse.json({});
    }),
  );
  useConnectivity.setState({ deviceOnline: false, serverReachable: true });
  await mountSettingsScreen(<DownloadClients />);
  await waitFor(() => expect(screen.getByTestId('settings-offline-state')).toBeTruthy());
});
