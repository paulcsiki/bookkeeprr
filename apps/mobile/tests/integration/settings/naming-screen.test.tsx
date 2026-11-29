import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Naming from '@/screens/settings/Naming';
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

const adminMe = () =>
  http.get('https://srv/api/mobile/me', () =>
    HttpResponse.json({ id: 1, username: 'admin', email: null, displayName: null, role: 'admin' }),
  );

const MANGA_TEMPLATES = {
  series_folder: '{series_title}',
  volume: '{series_title} - v{volume:00} [{group}].{ext}',
  chapter: '{series_title} - c{chapter:000} [{group}].{ext}',
  batch: '{series_title} - c{chapter_range} [{group}].{ext}',
  volume_subfolder: '',
};

const COMIC_TEMPLATES = {
  series_folder: '{publisher}/{series_title} ({series_year})',
  volume: '{series_title} v{volume:00} [{group}].{ext}',
  chapter: '{series_title} #{chapter:000} [{group}].{ext}',
  batch: '{series_title} #{chapter_range} [{group}].{ext}',
  volume_subfolder: '',
};

// GET that serves per-contentType templates from the query string.
const namingGet = () =>
  http.get('https://srv/api/settings/naming', ({ request }) => {
    const ct = new URL(request.url).searchParams.get('contentType') ?? 'manga';
    const templates = ct === 'comic' ? COMIC_TEMPLATES : MANGA_TEMPLATES;
    return HttpResponse.json({ contentType: ct, templates });
  });

function renderScreen() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <Naming />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

async function mount() {
  await act(async () => {
    await renderScreen();
  });
  await waitFor(() => expect(screen.getByTestId('naming-input-volume')).toBeTruthy());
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

it('renders the manga templates with a live preview and the example result', async () => {
  server.use(adminMe(), namingGet());
  await mount();

  expect(screen.getByTestId('naming-input-volume').props.value).toBe(
    '{series_title} - v{volume:00} [{group}].{ext}',
  );
  expect(screen.getByTestId('naming-preview-volume')).toHaveTextContent(
    '-> Chainsaw Man - v14 [LH].cbz',
  );
  // Empty subfolder is skipped.
  expect(screen.getByTestId('naming-preview-volume_subfolder')).toHaveTextContent('Skipped');
  expect(screen.getByTestId('naming-example-text')).toHaveTextContent(
    '/media/comics/Chainsaw Man/Chainsaw Man - v14 [LH].cbz',
  );
  expect(screen.queryByTestId('save-bar')).toBeNull();
});

it('shows the engine error and blocks save when a template is invalid', async () => {
  let put = false;
  server.use(
    adminMe(),
    namingGet(),
    http.put('https://srv/api/settings/naming', () => {
      put = true;
      return HttpResponse.json({ ok: true });
    }),
  );
  await mount();

  await type('naming-input-volume', '{series_title} c{chapter}');
  await waitFor(() =>
    expect(screen.getByTestId('naming-preview-volume')).toHaveTextContent(/not allowed in volume/),
  );
  expect(screen.getByText('Fix the template errors before saving')).toBeTruthy();
  expect(screen.getByTestId('naming-example-text')).toHaveTextContent(
    'Fix the template errors to see an example.',
  );
  expect(screen.getByTestId('save-bar-save').props.accessibilityState.disabled).toBe(true);
  await press('save-bar-save');
  expect(put).toBe(false);
});

it('switching to ebooks shows the book templates only', async () => {
  server.use(adminMe(), namingGet());
  await mount();
  expect(screen.getByTestId('naming-input-chapter')).toBeTruthy();
  await press('naming-ct-ebook');
  await waitFor(() => expect(screen.getByText('Book folder')).toBeTruthy());
  expect(screen.queryByTestId('naming-input-chapter')).toBeNull();
  expect(screen.getByText('Book file')).toBeTruthy();
  expect(screen.queryByTestId('naming-input-batch')).toBeNull();
});

it('loads comic templates when switching content type', async () => {
  server.use(adminMe(), namingGet());
  await mount();
  await press('naming-ct-comic');
  await waitFor(() =>
    expect(screen.getByTestId('naming-input-series_folder').props.value).toBe(
      '{publisher}/{series_title} ({series_year})',
    ),
  );
  expect(screen.getByText('Issue file')).toBeTruthy();
});

it('PUTs { templates } to ?contentType=manga on save', async () => {
  const cap: { url: string | null; body: Record<string, unknown> | null } = {
    url: null,
    body: null,
  };
  server.use(
    adminMe(),
    namingGet(),
    http.put('https://srv/api/settings/naming', async ({ request }) => {
      cap.url = request.url;
      cap.body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ ok: true });
    }),
  );
  await mount();

  await type('naming-input-series_folder', '{series_title}!');
  await press('save-bar-save');

  await waitFor(() => expect(cap.body).not.toBeNull());
  expect(cap.url).toContain('contentType=manga');
  expect(cap.body).toEqual({
    templates: {
      series_folder: '{series_title}!',
      volume: MANGA_TEMPLATES.volume,
      chapter: MANGA_TEMPLATES.chapter,
      batch: MANGA_TEMPLATES.batch,
      volume_subfolder: '',
    },
  });
  await waitFor(() =>
    expect(useToasts.getState().toasts.some((x) => x.message.startsWith('Naming saved'))).toBe(
      true,
    ),
  );
});

it('offers "Rename files" when the saved templates misplace files', async () => {
  server.use(
    adminMe(),
    namingGet(),
    http.put('https://srv/api/settings/naming', () =>
      HttpResponse.json({ ok: true, misplacedFiles: 1 }),
    ),
  );
  useToasts.setState({ toasts: [] });
  await mount();
  await type('naming-input-series_folder', '{series_title}!');
  await press('save-bar-save');
  await waitFor(() =>
    expect(useToasts.getState().toasts.some((x) => x.action?.label === 'Rename files')).toBe(true),
  );
  expect(useToasts.getState().toasts.find((x) => x.action)?.message).toBe(
    '1 file is now in the wrong folder or named the old way',
  );
});

it('Reset puts the shipped defaults for the type back', async () => {
  server.use(adminMe(), namingGet());
  await mount();
  await type('naming-input-volume', 'custom {series_title}.{ext}');
  await press('naming-reset');
  expect(screen.getByTestId('naming-input-volume').props.value).toBe(
    '{series_title} - v{volume:00} [{group}].{ext}',
  );
});

it('a token chip inserts at the end of the focused template', async () => {
  server.use(adminMe(), namingGet());
  await mount();
  await act(async () => {
    await fireEvent(screen.getByTestId('naming-input-series_folder'), 'focus');
  });
  await press('naming-token-publisher');
  expect(screen.getByTestId('naming-input-series_folder').props.value).toBe(
    '{series_title}{publisher}',
  );
});

it('switching type with unsaved edits asks first, and Discard and switch moves on', async () => {
  server.use(adminMe(), namingGet());
  await mount();
  await type('naming-input-volume', '{series_title}.{ext}');
  await press('naming-ct-comic');
  await waitFor(() => expect(screen.getByTestId('naming-discard-confirm')).toBeTruthy());
  // Still on manga.
  expect(screen.getByTestId('naming-input-volume').props.value).toBe('{series_title}.{ext}');
  await press('naming-discard-confirm');
  await waitFor(() =>
    expect(screen.getByTestId('naming-input-volume').props.value).toBe(COMIC_TEMPLATES.volume),
  );
  expect(screen.queryByTestId('save-bar')).toBeNull();
});

it('a member sees the templates read-only: no editing, Reset, tokens or Save', async () => {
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
    namingGet(),
  );
  await act(async () => {
    await renderScreen();
  });
  await waitFor(() => expect(screen.getByTestId('naming-readonly-note')).toBeTruthy());
  expect(screen.getByTestId('naming-readonly-note')).toHaveTextContent(
    'Only an administrator can change naming.',
  );
  await waitFor(() =>
    expect(screen.getByTestId('naming-input-volume').props.value).toBe(MANGA_TEMPLATES.volume),
  );
  expect(screen.getByTestId('naming-input-volume').props.editable).toBe(false);
  expect(screen.getByTestId('naming-preview-volume')).toHaveTextContent(
    '-> Chainsaw Man - v14 [LH].cbz',
  );
  expect(screen.queryByTestId('naming-reset')).toBeNull();
  expect(screen.queryByTestId('naming-token-series_title')).toBeNull();
  // Other content types stay browsable.
  await press('naming-ct-comic');
  await waitFor(() =>
    expect(screen.getByTestId('naming-input-volume').props.value).toBe(COMIC_TEMPLATES.volume),
  );
  expect(screen.queryByTestId('save-bar')).toBeNull();
});
