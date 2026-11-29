import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import LibrarySync from '@/screens/settings/LibrarySync';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { server } from '../../mocks/server';
import { http, HttpResponse } from 'msw';
import { useToasts } from '@/state/toastStore';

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

const mockGoBack = jest.fn();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: jest.fn(),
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
    useRoute: () => ({ params: {}, key: 'mock-route', name: 'MockRoute' }),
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

const MASK = '••••••••';

const absGet = (
  overrides: Partial<{
    baseUrl: string | null;
    apiToken: string | null;
    libraryId: string | null;
    contentTypes: string[];
    enabled: boolean;
    configured: boolean;
  }> = {},
) =>
  http.get('https://srv/api/settings/library-sync/audiobookshelf', () =>
    HttpResponse.json({
      baseUrl: 'https://abs.example',
      apiToken: null,
      libraryId: null,
      contentTypes: ['audiobook'],
      enabled: false,
      configured: false,
      ...overrides,
    }),
  );

const calibreGet = (
  overrides: Partial<{
    baseUrl: string | null;
    username: string | null;
    password: string | null;
    libraryId: string;
    contentTypes: string[];
    enabled: boolean;
    configured: boolean;
  }> = {},
) =>
  http.get('https://srv/api/settings/library-sync/calibre', () =>
    HttpResponse.json({
      baseUrl: 'https://cal.example',
      username: 'reader',
      password: MASK,
      libraryId: 'Calibre Library',
      contentTypes: ['ebook'],
      enabled: true,
      configured: true,
      ...overrides,
    }),
  );

function renderScreen() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <LibrarySync />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

async function mount(...handlers: Parameters<typeof server.use>) {
  server.use(adminMe(), ...handlers);
  await act(async () => {
    await renderScreen();
  });
  await waitFor(() => expect(screen.getByTestId('abs-card')).toBeTruthy());
}

const press = async (id: string) => {
  await act(async () => {
    await fireEvent.press(screen.getByTestId(id));
  });
};
const type = async (id: string, value: string) => {
  await act(async () => {
    await fireEvent.changeText(screen.getByTestId(id), value);
  });
};

function capture(path: string) {
  const cap: { body: Record<string, unknown> | null } = { body: null };
  server.use(
    http.patch(`https://srv/api/settings/library-sync/${path}`, async ({ request }) => {
      cap.body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ ok: true });
    }),
  );
  return cap;
}

it('shows both integrations, off ones collapsed to their switch', async () => {
  await mount(absGet(), calibreGet());
  // ABS is off: only the header switch shows.
  expect(screen.queryByTestId('abs-baseurl')).toBeNull();
  expect(screen.getByText('Off. Turn it on to rescan Audiobookshelf after imports.')).toBeTruthy();
  // Calibre is on and connected.
  expect(screen.getByTestId('cal-baseurl').props.value).toBe('https://cal.example');
  expect(screen.getByTestId('cal-username').props.value).toBe('reader');
  expect(screen.getByTestId('cal-password-stored')).toBeTruthy();
  expect(screen.getByTestId('cal-library').props.value).toBe('Calibre Library');
  expect(screen.queryByTestId('save-bar')).toBeNull();
});

it('Audiobookshelf: enabling it, editing the URL and saving PATCHes without the configured flag', async () => {
  const abs = capture('audiobookshelf');
  const cal = capture('calibre');
  await mount(absGet(), calibreGet());
  await press('abs-enabled');
  await type('abs-baseurl', 'https://abs.new');
  await type('abs-token-input', 'secret-token');
  await press('save-bar-save');
  await waitFor(() => expect(abs.body).not.toBeNull());
  expect(abs.body).toEqual({
    baseUrl: 'https://abs.new',
    apiToken: 'secret-token',
    libraryId: null,
    contentTypes: ['audiobook'],
    enabled: true,
  });
  // Calibre was not touched.
  expect(cal.body).toBeNull();
  await waitFor(() =>
    expect(useToasts.getState().toasts.some((x) => x.message === 'Library sync saved')).toBe(true),
  );
});

it('a stored token is kept (sent blank) until it is replaced', async () => {
  const abs = capture('audiobookshelf');
  await mount(
    absGet({ enabled: true, apiToken: MASK, configured: true, libraryId: 'lib1' }),
    calibreGet(),
    http.get('https://srv/api/settings/library-sync/audiobookshelf/libraries', () =>
      HttpResponse.json({ libraries: [{ id: 'lib1', name: 'Audiobooks', mediaType: 'book' }] }),
    ),
  );
  expect(screen.getByTestId('abs-token-stored')).toBeTruthy();
  await type('abs-baseurl', 'https://abs.example/');
  await press('save-bar-save');
  await waitFor(() => expect(abs.body).not.toBeNull());
  expect(abs.body?.apiToken).toBe('');
  expect(abs.body?.libraryId).toBe('lib1');
});

it('when connected the library picker lists the server libraries and saves the choice', async () => {
  const abs = capture('audiobookshelf');
  await mount(
    absGet({ enabled: true, apiToken: MASK, configured: true, libraryId: 'lib1' }),
    calibreGet({ enabled: false }),
    http.get('https://srv/api/settings/library-sync/audiobookshelf/libraries', () =>
      HttpResponse.json({
        libraries: [
          { id: 'lib1', name: 'Audiobooks', mediaType: 'book' },
          { id: 'lib2', name: 'Podcasts', mediaType: 'podcast' },
        ],
      }),
    ),
  );
  await waitFor(() => expect(screen.getByTestId('abs-library-lib2')).toBeTruthy());
  expect(screen.getByTestId('abs-library-lib1').props.accessibilityState.checked).toBe(true);
  await press('abs-library-lib2');
  await press('save-bar-save');
  await waitFor(() => expect(abs.body).not.toBeNull());
  expect(abs.body?.libraryId).toBe('lib2');
});

it('the content-type chips edit the types to rescan after importing', async () => {
  const abs = capture('audiobookshelf');
  await mount(
    absGet({ enabled: true, apiToken: MASK, configured: true, libraryId: 'lib1' }),
    calibreGet({ enabled: false }),
    http.get('https://srv/api/settings/library-sync/audiobookshelf/libraries', () =>
      HttpResponse.json({ libraries: [] }),
    ),
  );
  await press('abs-ct-ebook');
  await press('save-bar-save');
  await waitFor(() => expect(abs.body).not.toBeNull());
  // Server vocabulary, canonical order.
  expect(abs.body?.contentTypes).toEqual(['ebook', 'audiobook']);
});

it('Calibre: saving keeps the password blank and trims empty fields to null', async () => {
  const cal = capture('calibre');
  await mount(absGet(), calibreGet());
  await type('cal-username', '');
  await type('cal-baseurl', 'https://cal.new');
  await press('save-bar-save');
  await waitFor(() => expect(cal.body).not.toBeNull());
  expect(cal.body).toEqual({
    baseUrl: 'https://cal.new',
    username: null,
    password: '',
    libraryId: 'Calibre Library',
    contentTypes: ['ebook'],
    enabled: true,
  });
});

it('Send test scan reports success, and failure text from the server', async () => {
  await mount(
    absGet({ enabled: true, apiToken: MASK, configured: true, libraryId: 'lib1' }),
    calibreGet({ enabled: false }),
    http.get('https://srv/api/settings/library-sync/audiobookshelf/libraries', () =>
      HttpResponse.json({ libraries: [] }),
    ),
    http.post('https://srv/api/settings/library-sync/audiobookshelf/test', () =>
      HttpResponse.json({ ok: true }, { status: 202 }),
    ),
  );
  await press('abs-test');
  await waitFor(() => expect(screen.getByTestId('abs-test-ok')).toBeTruthy());
  expect(screen.getByText('Scan triggered')).toBeTruthy();

  server.use(
    http.post('https://srv/api/settings/library-sync/audiobookshelf/test', () =>
      HttpResponse.json({ error: '401 Unauthorized' }, { status: 502 }),
    ),
  );
  await press('abs-test');
  await waitFor(() => expect(screen.getByTestId('abs-test-fail')).toBeTruthy());
  expect(screen.getByText('401 Unauthorized')).toBeTruthy();
});

it('the test button waits for unsaved changes to be saved', async () => {
  await mount(
    absGet({ enabled: true, apiToken: MASK, configured: true, libraryId: 'lib1' }),
    calibreGet({ enabled: false }),
    http.get('https://srv/api/settings/library-sync/audiobookshelf/libraries', () =>
      HttpResponse.json({ libraries: [] }),
    ),
  );
  expect(screen.getByTestId('abs-test').props.accessibilityState.disabled).toBe(false);
  await type('abs-baseurl', 'https://elsewhere');
  expect(screen.getByTestId('abs-test').props.accessibilityState.disabled).toBe(true);
  expect(
    screen.getByText('The test uses the saved settings. Save your changes first.'),
  ).toBeTruthy();
});

it('a rejected save keeps the form and toasts the server message', async () => {
  server.use(
    http.patch('https://srv/api/settings/library-sync/audiobookshelf', () =>
      HttpResponse.json({ error: 'baseUrl must be an http(s) URL' }, { status: 400 }),
    ),
  );
  await mount(absGet(), calibreGet());
  await press('abs-enabled');
  await press('save-bar-save');
  await waitFor(() =>
    expect(
      useToasts.getState().toasts.some((x) => x.message === 'baseUrl must be an http(s) URL'),
    ).toBe(true),
  );
  expect(screen.getByTestId('save-bar')).toBeTruthy();
});

it('non-admin sees the read-only note', async () => {
  server.use(
    http.get('https://srv/api/mobile/me', () =>
      HttpResponse.json({
        id: 2,
        username: 'reader',
        email: null,
        displayName: null,
        role: 'user',
      }),
    ),
    absGet(),
    calibreGet(),
  );
  await act(async () => {
    await renderScreen();
  });
  await waitFor(() => expect(screen.getByTestId('library-sync-readonly-note')).toBeTruthy());
  expect(screen.queryByTestId('abs-card')).toBeNull();
});
