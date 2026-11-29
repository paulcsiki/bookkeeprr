/**
 * Move file (re-route) sheet and its entry points: content-type aware kind
 * control, error copy (409 keeps the sheet open), offline disables Move,
 * members see no Move file.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { RerouteSheet, type RerouteSource } from '@/features/series/RerouteSheet';
import { VolumeSheet } from '@/features/series/sheets';
import type { SeriesDetail, Volume } from '@/api/schemas';
import { useConnectivity } from '@/state/connectivityStore';
import { useToasts } from '@/state/toastStore';
import { server } from '../../mocks/server';

jest.mock('@/components/Cover', () => ({ Cover: () => null }));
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

const series = (contentType: string, extra: Partial<SeriesDetail> = {}) =>
  ({
    id: 1,
    title: 'Alpha',
    contentType,
    coverUrl: null,
    volumesList: [],
    ...extra,
  }) as unknown as SeriesDetail;

const source: RerouteSource = {
  kind: 'volume',
  number: '3',
  volumeId: 30,
  files: [{ id: 9, format: 'epub', sizeBytes: 2_200_000 }],
};

function wrap(node: React.ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return (
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>{node}</QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

async function mountSheet(s: SeriesDetail, onClose = jest.fn(), src: RerouteSource = source) {
  await render(wrap(<RerouteSheet s={s} source={src} onClose={onClose} />));
  await waitFor(() => expect(screen.getByTestId('reroute-submit')).toBeTruthy());
  return onClose;
}

async function typeNumber(n: string) {
  await act(async () => {
    await fireEvent.changeText(screen.getByTestId('reroute-number'), n);
  });
}

beforeEach(() => {
  useConnectivity.setState({ deviceOnline: true, serverReachable: true });
  useToasts.setState({ toasts: [] });
  server.use(
    http.get('https://srv/api/library/search', () =>
      HttpResponse.json({
        query: 'b',
        series: [
          { id: 2, title: 'Beta', contentType: 'ebook', matchedField: 'title' },
          { id: 3, title: 'Gamma', contentType: 'comic', matchedField: 'title' },
        ],
        collections: [],
        groups: [],
      }),
    ),
  );
});

it('shows the file facts and the kind choices of the target series', async () => {
  await mountSheet(series('manga'));
  expect(screen.getByTestId('reroute-facts').props.children).toBe('Vol. 3 · EPUB · 2.1 MiB');
  expect(screen.getByTestId('reroute-kind')).toBeTruthy();
  expect(screen.getByText('Volume')).toBeTruthy();
  expect(screen.getByText('Chapter')).toBeTruthy();
});

it('hides the kind control for an ebook or audiobook target', async () => {
  await mountSheet(series('audio'));
  expect(screen.queryByTestId('reroute-kind')).toBeNull();
  expect(screen.getByText('Part number')).toBeTruthy();
});

it('follows the picked destination and confirms a move to another series', async () => {
  await mountSheet(series('manga'));
  await act(async () => {
    await fireEvent.changeText(screen.getByTestId('reroute-search'), 'b');
  });
  await waitFor(() => expect(screen.getByTestId('reroute-dest-2')).toBeTruthy(), {
    timeout: 3000,
  });
  await act(async () => {
    await fireEvent.press(screen.getByTestId('reroute-dest-2'));
  });
  expect(screen.queryByTestId('reroute-kind')).toBeNull();
  expect(screen.getByText('Book number')).toBeTruthy();
  await typeNumber('1');
  expect(screen.getByTestId('reroute-confirm').props.children).toBe(
    'Move Vol. 3 of Alpha to Book 1 of Beta?',
  );
  await act(async () => {
    await fireEvent.press(screen.getByTestId('reroute-dest-3'));
  });
  expect(screen.getByText('Trade')).toBeTruthy();
  expect(screen.getByText('Issue')).toBeTruthy();
});

it('moves the file, toasts and closes', async () => {
  let body: unknown = null;
  server.use(
    http.post('https://srv/api/library-files/:id/reroute', async ({ request }) => {
      body = await request.json();
      return HttpResponse.json({ oldPath: '/a', newPath: '/b', libraryFileId: 9 });
    }),
  );
  const onClose = await mountSheet(series('manga'));
  await typeNumber('1');
  await act(async () => {
    await fireEvent.press(screen.getByTestId('reroute-submit'));
  });
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(body).toEqual({ seriesId: 1, volumeNumber: 1 });
  expect(useToasts.getState().toasts.map((t) => t.message)).toContain(
    'Moved to Volume 1 of Alpha.',
  );
});

it('a 409 keeps the sheet open with the reason', async () => {
  server.use(
    http.post('https://srv/api/library-files/:id/reroute', () =>
      HttpResponse.json(
        { error: 'destination exists', code: 'destination-exists' },
        { status: 409 },
      ),
    ),
  );
  const onClose = await mountSheet(series('manga'));
  await typeNumber('1');
  await act(async () => {
    await fireEvent.press(screen.getByTestId('reroute-submit'));
  });
  await waitFor(() =>
    expect(screen.getByTestId('reroute-error').props.children).toBe(
      'A file is already at that spot. Pick another number.',
    ),
  );
  expect(onClose).not.toHaveBeenCalled();
});

it('a missing source file keeps the sheet open with the scan hint', async () => {
  server.use(
    http.post('https://srv/api/library-files/:id/reroute', () =>
      HttpResponse.json(
        { error: 'the file is missing on disk', code: 'source-missing' },
        { status: 404 },
      ),
    ),
  );
  const onClose = await mountSheet(series('manga'));
  await typeNumber('1');
  await act(async () => {
    await fireEvent.press(screen.getByTestId('reroute-submit'));
  });
  await waitFor(() =>
    expect(screen.getByTestId('reroute-error').props.children).toBe(
      'This file is missing on the server. Run a library scan.',
    ),
  );
  expect(onClose).not.toHaveBeenCalled();
});

it('a plain 404 closes the sheet and asks for a refetch', async () => {
  server.use(
    http.post('https://srv/api/library-files/:id/reroute', () =>
      HttpResponse.json({ error: 'library file not found' }, { status: 404 }),
    ),
  );
  const onClose = jest.fn();
  const onGone = jest.fn();
  await render(
    wrap(<RerouteSheet s={series('manga')} source={source} onClose={onClose} onGone={onGone} />),
  );
  await waitFor(() => expect(screen.getByTestId('reroute-submit')).toBeTruthy());
  await typeNumber('1');
  await act(async () => {
    await fireEvent.press(screen.getByTestId('reroute-submit'));
  });
  await waitFor(() => expect(onGone).toHaveBeenCalled());
  expect(onClose).toHaveBeenCalled();
  expect(useToasts.getState().toasts.map((t) => t.message)).toContain(
    'This file or series no longer exists.',
  );
});

it('a 403 says only admins can move files and keeps the sheet open', async () => {
  server.use(
    http.post('https://srv/api/library-files/:id/reroute', () =>
      HttpResponse.json({ message: 'forbidden' }, { status: 403 }),
    ),
  );
  const onClose = await mountSheet(series('manga'));
  await typeNumber('1');
  await act(async () => {
    await fireEvent.press(screen.getByTestId('reroute-submit'));
  });
  await waitFor(() =>
    expect(screen.getByTestId('reroute-error').props.children).toBe('Only admins can move files.'),
  );
  expect(onClose).not.toHaveBeenCalled();
});

it('validates the number inline', async () => {
  await mountSheet(series('manga'));
  await typeNumber('0');
  expect(screen.getByText('Enter a whole number, 1 or more.')).toBeTruthy();
  expect(screen.getByTestId('reroute-submit').props.accessibilityState.disabled).toBe(true);
});

it('offline: Move is disabled with a hint', async () => {
  useConnectivity.setState({ deviceOnline: false, serverReachable: false });
  await mountSheet(series('manga'));
  await typeNumber('1');
  expect(screen.getByText('Connect to move files')).toBeTruthy();
  expect(screen.getByTestId('reroute-submit').props.accessibilityState.disabled).toBe(true);
});

it('lists every file of a multi-file unit, all checked', async () => {
  await mountSheet(series('audio'), jest.fn(), {
    kind: 'volume',
    number: '1',
    volumeId: 4,
    files: [
      { id: 21, format: 'mp3', sizeBytes: 1000 },
      { id: 22, format: 'mp3', sizeBytes: 1000 },
    ],
  });
  expect(screen.getByTestId('reroute-facts').props.children).toBe('Part 1 · 2 files');
  expect(screen.getByTestId('reroute-file-21').props.accessibilityState.checked).toBe(true);
  expect(screen.getByTestId('reroute-file-22').props.accessibilityState.checked).toBe(true);
});

it('file-not-found closes the sheet and asks for a refetch', async () => {
  server.use(
    http.post('https://srv/api/library-files/:id/reroute', () =>
      HttpResponse.json(
        { error: 'library file not found', code: 'file-not-found' },
        { status: 404 },
      ),
    ),
  );
  const onClose = jest.fn();
  const onGone = jest.fn();
  await render(
    wrap(<RerouteSheet s={series('manga')} source={source} onClose={onClose} onGone={onGone} />),
  );
  await waitFor(() => expect(screen.getByTestId('reroute-submit')).toBeTruthy());
  await typeNumber('1');
  await act(async () => {
    await fireEvent.press(screen.getByTestId('reroute-submit'));
  });
  await waitFor(() => expect(onGone).toHaveBeenCalled());
  expect(onClose).toHaveBeenCalled();
  expect(useToasts.getState().toasts.map((t) => t.message)).toContain(
    'This file no longer exists.',
  );
});

it('series-not-found keeps the sheet open to pick another destination', async () => {
  server.use(
    http.post('https://srv/api/library-files/:id/reroute', () =>
      HttpResponse.json(
        { error: 'target series not found', code: 'series-not-found' },
        { status: 404 },
      ),
    ),
  );
  const onClose = jest.fn();
  const onGone = jest.fn();
  await render(
    wrap(<RerouteSheet s={series('manga')} source={source} onClose={onClose} onGone={onGone} />),
  );
  await waitFor(() => expect(screen.getByTestId('reroute-submit')).toBeTruthy());
  await typeNumber('1');
  await act(async () => {
    await fireEvent.press(screen.getByTestId('reroute-submit'));
  });
  await waitFor(() =>
    expect(screen.getByTestId('reroute-error').props.children).toBe(
      'That series no longer exists. Pick another.',
    ),
  );
  expect(onClose).not.toHaveBeenCalled();
  expect(onGone).not.toHaveBeenCalled();
});

describe('chapter files', () => {
  const chapterSrc = (files: RerouteSource['files']): RerouteSource => ({
    kind: 'chapter',
    number: '12',
    files,
  });

  it('shows the format and size of a single chapter file', async () => {
    await mountSheet(
      series('manga'),
      jest.fn(),
      chapterSrc([{ id: 41, format: 'CBZ', sizeBytes: 2_200_000 }]),
    );
    expect(screen.getByTestId('reroute-facts').props.children).toBe('Ch. 12 · CBZ · 2.1 MiB');
  });

  it('moves every file of a chapter, one call at a time in order', async () => {
    const posted: string[] = [];
    server.use(
      http.post('https://srv/api/library-files/:id/reroute', ({ params }) => {
        posted.push(String(params.id));
        return HttpResponse.json({
          oldPath: `/a/${String(params.id)}`,
          newPath: `/b/${String(params.id)}`,
          libraryFileId: Number(params.id),
        });
      }),
    );
    const onClose = await mountSheet(
      series('manga'),
      jest.fn(),
      chapterSrc([
        { id: 41, format: 'CBZ', sizeBytes: 1000 },
        { id: 42, format: 'PDF', sizeBytes: 1000 },
      ]),
    );
    expect(screen.getByTestId('reroute-facts').props.children).toBe('Ch. 12 · 2 files');
    expect(screen.getByTestId('reroute-file-41').props.accessibilityState.checked).toBe(true);
    expect(screen.getByTestId('reroute-file-42').props.accessibilityState.checked).toBe(true);
    await typeNumber('13');
    await act(async () => {
      await fireEvent.press(screen.getByTestId('reroute-submit'));
    });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(posted).toEqual(['41', '42']);
  });
});

describe('VolumeSheet Move file', () => {
  const v = {
    id: 30,
    number: 3,
    title: null,
    status: 'imported',
    publishedAt: null,
    read: 'unread',
    libraryFileId: 9,
  } as Volume;
  const base = {
    s: series('manga'),
    onClose: jest.fn(),
    onRead: jest.fn(),
    onToggleRead: jest.fn(),
    onDownload: jest.fn(),
  };

  it('members see no Move file', async () => {
    await render(wrap(<VolumeSheet v={v} {...base} />));
    await waitFor(() => expect(screen.getByTestId('volume-action-read')).toBeTruthy());
    expect(screen.queryByTestId('volume-action-move')).toBeNull();
  });

  it('admins move from below Download; offline it is disabled', async () => {
    const onMove = jest.fn();
    const view = await render(wrap(<VolumeSheet v={v} {...base} onMove={onMove} online />));
    await waitFor(() => expect(screen.getByTestId('volume-action-move')).toBeTruthy());
    await act(async () => {
      await fireEvent.press(screen.getByTestId('volume-action-move'));
    });
    expect(onMove).toHaveBeenCalledWith(v);
    await view.rerender(wrap(<VolumeSheet v={v} {...base} onMove={onMove} online={false} />));
    const item = screen.getByTestId('volume-action-move');
    expect(item.props.accessibilityState.disabled).toBe(true);
    expect(screen.getByText('Connect to move files')).toBeTruthy();
  });
});
