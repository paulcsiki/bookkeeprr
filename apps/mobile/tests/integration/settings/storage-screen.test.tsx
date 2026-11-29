import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Storage from '@/screens/settings/Storage';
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

const fullStorage = () => ({
  contentTypePaths: {
    manga: { libraryRoot: '', qbtCategory: '' },
    comic: { libraryRoot: '', qbtCategory: '' },
    light_novel: { libraryRoot: '', qbtCategory: '' },
    ebook: { libraryRoot: '', qbtCategory: '' },
    audiobook: { libraryRoot: '', qbtCategory: '' },
  },
  torrentCleanup: { mode: 'never', deleteFiles: false },
  imageCache: { enabled: false, dir: '' },
});

const storageGet = (override?: Record<string, unknown>) =>
  http.get('https://srv/api/settings/storage', () =>
    HttpResponse.json({ ...fullStorage(), ...override }),
  );

function renderScreen() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <Storage />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

const folderBody = (over: Record<string, { libraryRoot: string; qbtCategory: string }> = {}) => ({
  manga: { libraryRoot: '', qbtCategory: '', ...over.manga },
  comic: { libraryRoot: '', qbtCategory: '' },
  light_novel: { libraryRoot: '', qbtCategory: '' },
  ebook: { libraryRoot: '', qbtCategory: '' },
  audiobook: { libraryRoot: '', qbtCategory: '' },
});

function capturePut() {
  const captured: { body: Record<string, unknown> | null } = { body: null };
  server.use(
    http.put('https://srv/api/settings/storage', async ({ request }) => {
      captured.body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ ok: true });
    }),
  );
  return captured;
}

async function mount() {
  await act(async () => {
    await renderScreen();
  });
  await waitFor(() => expect(screen.getByTestId('storage-folder-manga')).toBeTruthy());
}

const save = async () => {
  await act(async () => {
    await fireEvent.press(screen.getByTestId('save-bar-save'));
  });
};

it('lists the five library folders with their defaults and the cleanup and cache cards', async () => {
  server.use(adminMe(), storageGet());
  await mount();
  for (const ct of ['manga', 'comic', 'light_novel', 'ebook', 'audiobook']) {
    expect(screen.getByTestId(`storage-folder-${ct}`)).toBeTruthy();
  }
  expect(screen.getByText('/media/comics · bookkeeprr-manga')).toBeTruthy();
  expect(screen.getByText('/media/audiobooks · bookkeeprr-audiobook')).toBeTruthy();
  expect(screen.getByTestId('storage-cleanup-never')).toBeTruthy();
  expect(screen.getByTestId('storage-cache-enabled')).toBeTruthy();
  // Nothing edited: no save bar, no delete-files switch while the mode is Never.
  expect(screen.queryByTestId('save-bar')).toBeNull();
  expect(screen.queryByTestId('storage-delete-files')).toBeNull();
});

it('editing a folder in its sheet and saving PUTs the full object', async () => {
  const put = capturePut();
  server.use(adminMe(), storageGet());
  await mount();

  await act(async () => {
    await fireEvent.press(screen.getByTestId('storage-folder-manga'));
  });
  await waitFor(() => expect(screen.getByTestId('storage-manga-root')).toBeTruthy());
  await act(async () => {
    await fireEvent.changeText(screen.getByTestId('storage-manga-root'), '/data/manga');
    await fireEvent.changeText(screen.getByTestId('storage-manga-category'), 'books-manga');
  });
  await save();

  await waitFor(() => expect(put.body).not.toBeNull());
  expect(put.body).toEqual({
    contentTypePaths: folderBody({
      manga: { libraryRoot: '/data/manga', qbtCategory: 'books-manga' },
    }),
    torrentCleanup: { mode: 'never', deleteFiles: false },
    imageCache: { enabled: false, dir: '' },
  });
  // The row now shows the saved folder and category.
  await waitFor(() => expect(screen.getByText('/data/manga · books-manga')).toBeTruthy());
});

it('a relative folder blocks Save with a message', async () => {
  server.use(adminMe(), storageGet());
  await mount();
  await act(async () => {
    await fireEvent.press(screen.getByTestId('storage-folder-ebook'));
  });
  await waitFor(() => expect(screen.getByTestId('storage-ebook-root')).toBeTruthy());
  await act(async () => {
    await fireEvent.changeText(screen.getByTestId('storage-ebook-root'), 'media/books');
  });
  expect(screen.getByText('Must be an absolute path.')).toBeTruthy();
  expect(screen.getByText('Fix the folder paths before saving')).toBeTruthy();
  expect(screen.getByTestId('save-bar-save').props.accessibilityState.disabled).toBe(true);
});

it('Ratio mode reveals the stepper and Save includes ratio only', async () => {
  const put = capturePut();
  server.use(adminMe(), storageGet());
  await mount();

  expect(screen.queryByTestId('storage-ratio')).toBeNull();
  await act(async () => {
    await fireEvent.press(screen.getByTestId('storage-cleanup-after_ratio'));
  });
  await waitFor(() => expect(screen.getByTestId('storage-ratio')).toBeTruthy());
  expect(screen.getByTestId('storage-delete-files')).toBeTruthy();
  await act(async () => {
    await fireEvent.changeText(screen.getByTestId('storage-ratio-input'), '1.5');
  });
  await save();

  await waitFor(() => expect(put.body).not.toBeNull());
  expect(put.body?.torrentCleanup).toEqual({ mode: 'after_ratio', ratio: 1.5, deleteFiles: false });
});

it('Seed time mode saves seedMinutes without ratio', async () => {
  const put = capturePut();
  server.use(adminMe(), storageGet());
  await mount();

  await act(async () => {
    await fireEvent.press(screen.getByTestId('storage-cleanup-after_seed_time'));
  });
  await waitFor(() => expect(screen.getByTestId('storage-seed-minutes')).toBeTruthy());
  await act(async () => {
    await fireEvent.press(screen.getByTestId('storage-seed-minutes-inc'));
  });
  await save();

  await waitFor(() => expect(put.body).not.toBeNull());
  const cleanup = put.body?.torrentCleanup as Record<string, unknown>;
  expect(cleanup).toEqual({ mode: 'after_seed_time', seedMinutes: 1500, deleteFiles: false });
});

it('a ratio of 0 blocks Save', async () => {
  server.use(adminMe(), storageGet());
  await mount();
  await act(async () => {
    await fireEvent.press(screen.getByTestId('storage-cleanup-after_ratio'));
  });
  await waitFor(() => expect(screen.getByTestId('storage-ratio')).toBeTruthy());
  await act(async () => {
    await fireEvent.changeText(screen.getByTestId('storage-ratio-input'), '0');
  });
  expect(screen.getByText('Enter a ratio greater than 0.')).toBeTruthy();
  expect(screen.getByTestId('save-bar-save').props.accessibilityState.disabled).toBe(true);
});

it('the cover cache switch shows the folder field and saves it', async () => {
  const put = capturePut();
  server.use(adminMe(), storageGet());
  await mount();

  expect(screen.queryByTestId('storage-cache-dir')).toBeNull();
  await act(async () => {
    await fireEvent.press(screen.getByTestId('storage-cache-enabled'));
  });
  await waitFor(() => expect(screen.getByTestId('storage-cache-dir')).toBeTruthy());
  await act(async () => {
    await fireEvent.changeText(screen.getByTestId('storage-cache-dir'), '/cache/covers');
  });
  await save();

  await waitFor(() => expect(put.body).not.toBeNull());
  expect(put.body?.imageCache).toEqual({ enabled: true, dir: '/cache/covers' });
});

it('Discard puts the saved values back', async () => {
  server.use(adminMe(), storageGet());
  await mount();
  await act(async () => {
    await fireEvent.press(screen.getByTestId('storage-cache-enabled'));
  });
  await waitFor(() => expect(screen.getByTestId('save-bar')).toBeTruthy());
  await act(async () => {
    await fireEvent.press(screen.getByTestId('save-bar-discard'));
  });
  expect(screen.queryByTestId('save-bar')).toBeNull();
  expect(screen.queryByTestId('storage-cache-dir')).toBeNull();
});

it('a rejected save keeps the form dirty and toasts the server message', async () => {
  server.use(
    adminMe(),
    storageGet(),
    http.put('https://srv/api/settings/storage', () =>
      HttpResponse.json({ error: 'libraryRoot must be absolute' }, { status: 400 }),
    ),
  );
  await mount();
  await act(async () => {
    await fireEvent.press(screen.getByTestId('storage-cache-enabled'));
  });
  await save();
  await waitFor(() =>
    expect(
      useToasts.getState().toasts.some((x) => x.message === 'libraryRoot must be absolute'),
    ).toBe(true),
  );
  expect(screen.getByTestId('save-bar')).toBeTruthy();
});

it('non-admin sees the read-only note, not the form', async () => {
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
    storageGet(),
  );
  await act(async () => {
    await renderScreen();
  });
  await waitFor(() => expect(screen.getByTestId('storage-readonly-note')).toBeTruthy());
  expect(screen.queryByTestId('storage-folder-manga')).toBeNull();
});

it('the back button goes back', async () => {
  server.use(adminMe(), storageGet());
  await mount();
  await act(async () => {
    await fireEvent.press(screen.getByTestId('back-button'));
  });
  expect(mockGoBack).toHaveBeenCalledTimes(1);
});

it('shows a retry when the settings cannot load', async () => {
  server.use(
    adminMe(),
    http.get('https://srv/api/settings/storage', () => HttpResponse.json({}, { status: 500 })),
  );
  await act(async () => {
    await renderScreen();
  });
  await waitFor(() => expect(screen.getByTestId('storage-error')).toBeTruthy());
  expect(screen.getByTestId('storage-retry')).toBeTruthy();
});
