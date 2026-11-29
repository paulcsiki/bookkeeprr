/**
 * Series "Add a download" (MagnetSheet): POSTs a pasted magnet to
 * /api/series/:id/manual-grab and shows the server's error wording.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { MagnetSheet } from '@/features/series/sheets';
import { pick } from '@react-native-documents/picker';
import { useConnectivity } from '@/state/connectivityStore';
import { server } from '../../mocks/server';
import { __getUnlinked, __resetBlobUtil } from '../../mocks/blob-util';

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

const MAGNET = 'magnet:?xt=urn:btih:c12fe1c06bba254a9dc9f519b335aa7c1367a88a';

async function mount(onDone = jest.fn(), onViewDownloads?: () => void) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  await render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <MagnetSheet
            open
            onClose={jest.fn()}
            seriesId={1}
            onDone={onDone}
            {...(onViewDownloads ? { onViewDownloads } : {})}
          />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
  await waitFor(() => expect(screen.getByTestId('input-magnet')).toBeTruthy());
  return onDone;
}

async function submit(text: string) {
  await act(async () => {
    await fireEvent.changeText(screen.getByTestId('input-magnet'), text);
  });
  await act(async () => {
    await fireEvent.press(screen.getByTestId('manual-grab-submit'));
  });
}

it('POSTs the pasted magnet and reports done', async () => {
  let received: unknown = null;
  server.use(
    http.post('https://srv/api/series/:id/manual-grab', async ({ request, params }) => {
      received = { id: params.id, body: await request.json() };
      return HttpResponse.json({ releaseId: 42, downloadId: 7 }, { status: 201 });
    }),
  );
  const onDone = await mount();
  await submit(MAGNET);
  await waitFor(() => expect(received).toEqual({ id: '1', body: { magnet: MAGNET } }));
  await waitFor(() => expect(onDone).toHaveBeenCalled());
});

it('a non-magnet cannot be submitted', async () => {
  let posted = false;
  server.use(
    http.post('https://srv/api/series/:id/manual-grab', () => {
      posted = true;
      return HttpResponse.json({ releaseId: 1, downloadId: 1 }, { status: 201 });
    }),
  );
  await mount();
  await submit('https://not-a-magnet.example');
  expect(screen.getByText(/doesn’t look like a magnet link/)).toBeTruthy();
  expect(posted).toBe(false);
});

it('a duplicate with a downloadId offers View download', async () => {
  const onView = jest.fn();
  server.use(
    http.post('https://srv/api/series/:id/manual-grab', () =>
      HttpResponse.json(
        {
          error: 'torrent already tracked by download #3 (failed)',
          code: 'duplicate-grab',
          downloadId: 3,
        },
        { status: 409 },
      ),
    ),
  );
  await mount(jest.fn(), onView);
  await submit(MAGNET);
  await waitFor(() => expect(screen.getByTestId('manual-grab-view-download')).toBeTruthy());
  await act(async () => {
    await fireEvent.press(screen.getByTestId('manual-grab-view-download'));
  });
  expect(onView).toHaveBeenCalledTimes(1);
});

it('a 502 offers no View download', async () => {
  server.use(
    http.post('https://srv/api/series/:id/manual-grab', () =>
      HttpResponse.json({ error: 'qBittorrent refused the torrent' }, { status: 502 }),
    ),
  );
  await mount(jest.fn(), jest.fn());
  await submit(MAGNET);
  await waitFor(() => expect(screen.getByTestId('manual-grab-error')).toBeTruthy());
  expect(screen.queryByTestId('manual-grab-view-download')).toBeNull();
});

it.each([
  [409, { error: 'torrent already tracked by download #3 (failed)', code: 'duplicate-grab' }],
  [502, { error: 'qBittorrent refused the torrent' }],
])('a %s shows the server wording', async (status, body) => {
  server.use(
    http.post('https://srv/api/series/:id/manual-grab', () => HttpResponse.json(body, { status })),
  );
  const onDone = await mount();
  await submit(MAGNET);
  await waitFor(() =>
    expect(screen.getByTestId('manual-grab-error')).toHaveTextContent(body.error),
  );
  expect(onDone).not.toHaveBeenCalled();
});

it('a 403 is a permission error', async () => {
  server.use(
    http.post('https://srv/api/series/:id/manual-grab', () =>
      HttpResponse.json({ message: 'admin only' }, { status: 403 }),
    ),
  );
  await mount();
  await submit(MAGNET);
  await waitFor(() =>
    expect(screen.getByTestId('manual-grab-error')).toHaveTextContent(
      'Only admins can add downloads.',
    ),
  );
});

describe('.torrent upload', () => {
  const picked = (over: Record<string, unknown> = {}) => [
    {
      uri: 'content://downloads/42',
      name: 'Vinland Saga v28.torrent',
      size: 20_000,
      type: 'application/x-bittorrent',
      nativeType: 'application/x-bittorrent',
      error: null,
      isVirtual: false,
      convertibleToMimeTypes: null,
      hasRequestedType: true,
      ...over,
    },
  ];

  it('uploads the picked file as multipart to the manual-grab route', async () => {
    let contentType: string | null = null;
    server.use(
      http.post('https://srv/api/series/:id/manual-grab', ({ request }) => {
        contentType = request.headers.get('content-type');
        return HttpResponse.json({ releaseId: 5, downloadId: 6 }, { status: 201 });
      }),
    );
    jest.mocked(pick).mockResolvedValueOnce(picked() as never);
    const onDone = await mount();
    await act(async () => {
      await fireEvent.press(screen.getByTestId('manual-grab-torrent'));
    });
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(contentType).not.toMatch(/application\/json/);
  });

  it('refuses a file that is not a .torrent without uploading', async () => {
    let posted = false;
    server.use(
      http.post('https://srv/api/series/:id/manual-grab', () => {
        posted = true;
        return HttpResponse.json({ releaseId: 1, downloadId: 1 }, { status: 201 });
      }),
    );
    jest.mocked(pick).mockResolvedValueOnce(picked({ name: 'notes.pdf' }) as never);
    await mount();
    await act(async () => {
      await fireEvent.press(screen.getByTestId('manual-grab-torrent'));
    });
    await waitFor(() =>
      expect(screen.getByTestId('manual-grab-error')).toHaveTextContent('Pick a .torrent file.'),
    );
    expect(posted).toBe(false);
  });

  // MA2-2: an empty file is its own problem, not "too large".
  it('says an empty .torrent is empty', async () => {
    jest.mocked(pick).mockResolvedValueOnce(picked({ size: 0 }) as never);
    await mount();
    await act(async () => {
      await fireEvent.press(screen.getByTestId('manual-grab-torrent'));
    });
    await waitFor(() =>
      expect(screen.getByTestId('manual-grab-error')).toHaveTextContent(
        'That .torrent file is empty.',
      ),
    );
  });

  // MA2-3: the cache copy is deleted once the upload settles, either way.
  it.each([
    ['succeeds', 201],
    ['fails', 502],
  ])('deletes the cached copy when the upload %s', async (_label, status) => {
    __resetBlobUtil();
    server.use(
      http.post('https://srv/api/series/:id/manual-grab', () =>
        status === 201
          ? HttpResponse.json({ releaseId: 5, downloadId: 6 }, { status })
          : HttpResponse.json({ error: 'qBittorrent refused the torrent' }, { status }),
      ),
    );
    jest.mocked(pick).mockResolvedValueOnce(picked() as never);
    await mount();
    await act(async () => {
      await fireEvent.press(screen.getByTestId('manual-grab-torrent'));
    });
    await waitFor(() => expect(__getUnlinked()).toEqual(['/cache/Vinland Saga v28.torrent']));
  });

  it('cancelling the picker does nothing', async () => {
    await mount();
    await act(async () => {
      await fireEvent.press(screen.getByTestId('manual-grab-torrent'));
    });
    expect(screen.queryByTestId('manual-grab-error')).toBeNull();
  });

  it('offline: no picker, no request', async () => {
    jest.mocked(pick).mockClear();
    await mount();
    await act(async () => {
      useConnectivity.setState({ deviceOnline: false, serverReachable: false });
    });
    await act(async () => {
      await fireEvent.press(screen.getByTestId('manual-grab-torrent'));
    });
    expect(pick).not.toHaveBeenCalled();
  });
});
