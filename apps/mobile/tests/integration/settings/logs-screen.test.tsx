import { Share, StyleSheet } from 'react-native';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Logs from '@/screens/settings/Logs';
import { PaneProvider, TabBarInsetProvider } from '@/components/kit';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { server } from '../../mocks/server';
import { http, HttpResponse } from 'msw';

// Controllable layout: phone by default; the tablet test flips it to landscape.
let mockLayoutOverride: { twoPane: boolean; isTablet: boolean } | null = null;
jest.mock('@/responsive/useLayout', () => {
  const actual = jest.requireActual('@/responsive/useLayout');
  return {
    ...actual,
    useLayout: () => {
      const base = actual.useLayout();
      if (!mockLayoutOverride) return base;
      return { ...base, ...mockLayoutOverride };
    },
  };
});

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

function mountFiles() {
  server.use(
    http.get('https://srv/api/mobile/me', () =>
      HttpResponse.json({
        id: 1,
        username: 'admin',
        email: null,
        displayName: null,
        role: 'admin',
      }),
    ),
    http.get('https://srv/api/audit/logs/files', () =>
      HttpResponse.json({
        files: [
          { name: 'old.log', sizeBytes: 10, mtime: 100 },
          { name: 'newest.log', sizeBytes: 20, mtime: 200 },
        ],
      }),
    ),
    http.get('https://srv/api/audit/logs/files/newest.log', () =>
      HttpResponse.json({
        lines: ['{"level":50,"time":1,"component":"x","msg":"boom"}', 'plain line'],
        totalBytes: 2,
        hasMore: true,
        nextBefore: 0,
      }),
    ),
  );
}

function renderScreen(inPane = false) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          {inPane ? (
            <PaneProvider value={{ kind: 'pane', maxWidth: 900 }}>
              <Logs />
            </PaneProvider>
          ) : (
            <Logs />
          )}
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

it('renders the logs screen, auto-selects the newest file, and parses lines', async () => {
  mountFiles();
  await act(async () => {
    await renderScreen();
  });

  await waitFor(() => expect(screen.getByTestId('screen-logs')).toBeTruthy());
  // Newest file auto-selected -> its name is on the picker and the viewer mounts.
  await waitFor(() => expect(screen.getByTestId('log-viewer')).toBeTruthy());
  expect(within(screen.getByTestId('log-file-picker')).getByText('newest.log')).toBeTruthy();
  // Parsed pino line shows its message, and the level is in the line.
  await waitFor(() => expect(screen.getByText(/boom/)).toBeTruthy());
  expect(screen.getByText(/ERR\s+x/)).toBeTruthy();
  // Raw unparseable line shown verbatim.
  expect(screen.getByText('plain line')).toBeTruthy();
  // hasMore -> load-earlier present.
  expect(screen.getByTestId('log-load-earlier')).toBeTruthy();
  // Live by default, as the design.
  expect(screen.getByText('Live')).toBeTruthy();
  expect(screen.getByText('Watching for new lines')).toBeTruthy();
});

it('counts lines per level on the toggles', async () => {
  mountFiles();
  await act(async () => {
    await renderScreen();
  });
  await waitFor(() => expect(screen.getByText(/boom/)).toBeTruthy());
  expect(within(screen.getByTestId('log-level-ERR')).getByText('1')).toBeTruthy();
  expect(within(screen.getByTestId('log-level-INFO')).getByText('0')).toBeTruthy();
});

it('a level toggle hides its lines; the others stay', async () => {
  mountFiles();
  await act(async () => {
    await renderScreen();
  });

  await waitFor(() => expect(screen.getByText(/boom/)).toBeTruthy());
  await act(async () => {
    await fireEvent.press(screen.getByTestId('log-level-ERR'));
  });
  await waitFor(() => expect(screen.queryByText(/boom/)).toBeNull());
  // A line without a level is not hidden by a level toggle.
  expect(screen.getByText('plain line')).toBeTruthy();
  // Turn it back on.
  await act(async () => {
    await fireEvent.press(screen.getByTestId('log-level-ERR'));
  });
  expect(screen.getByText(/boom/)).toBeTruthy();
});

it('the filter box narrows the lines and says when nothing matches', async () => {
  mountFiles();
  await act(async () => {
    await renderScreen();
  });
  await waitFor(() => expect(screen.getByText(/boom/)).toBeTruthy());
  await act(async () => {
    await fireEvent.changeText(screen.getByTestId('log-filter'), 'plain');
  });
  expect(screen.queryByText(/boom/)).toBeNull();
  expect(screen.getByText('plain line')).toBeTruthy();
  await act(async () => {
    await fireEvent.changeText(screen.getByTestId('log-filter'), 'zzz');
  });
  expect(screen.getByText('No lines match.')).toBeTruthy();
});

it('Wrap lines lets a line run to its full length', async () => {
  mountFiles();
  await act(async () => {
    await renderScreen();
  });
  await waitFor(() => expect(screen.getByText('plain line')).toBeTruthy());
  expect(screen.getByText('plain line').props.numberOfLines).toBe(1);
  await act(async () => {
    await fireEvent.press(screen.getByTestId('log-wrap'));
  });
  expect(screen.getByText('plain line').props.numberOfLines).toBeUndefined();
});

it('the file picker lists files with size and day and switches the file', async () => {
  mountFiles();
  server.use(
    http.get('https://srv/api/audit/logs/files/old.log', () =>
      HttpResponse.json({
        lines: ['from the old file'],
        totalBytes: 1,
        hasMore: false,
        nextBefore: 0,
      }),
    ),
  );
  await act(async () => {
    await renderScreen();
  });
  await waitFor(() => expect(screen.getByText('plain line')).toBeTruthy());
  await act(async () => {
    await fireEvent.press(screen.getByTestId('log-file-picker'));
  });
  const sheet = within(await screen.findByTestId('log-file-sheet'));
  expect(sheet.getByText(/^20 B · /)).toBeTruthy();
  expect(sheet.getByText(/^10 B · /)).toBeTruthy();
  await act(async () => {
    await fireEvent.press(sheet.getByTestId('log-file-old.log'));
  });
  await waitFor(() => expect(screen.getByText('from the old file')).toBeTruthy());
  expect(within(screen.getByTestId('log-file-picker')).getByText('old.log')).toBeTruthy();
});

it('Share log shares the visible lines as text', async () => {
  const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
  mountFiles();
  await act(async () => {
    await renderScreen();
  });
  await waitFor(() => expect(screen.getByText('plain line')).toBeTruthy());
  await act(async () => {
    await fireEvent.press(screen.getByTestId('log-share'));
  });
  expect(share).toHaveBeenCalledWith(
    expect.objectContaining({
      title: 'newest.log',
      message: expect.stringContaining('plain line'),
    }),
  );
  expect(share.mock.calls[0]![0].message).toMatch(/ERR\s+x boom/);
  share.mockRestore();
});

it('a non-admin sees the administrator note', async () => {
  server.use(
    http.get('https://srv/api/mobile/me', () =>
      HttpResponse.json({ id: 2, username: 's', email: null, displayName: null, role: 'user' }),
    ),
  );
  await act(async () => {
    await renderScreen();
  });
  expect(await screen.findByTestId('logs-readonly-note')).toBeTruthy();
});

// Tail page (no `before`) returns the newest lines + hasMore/nextBefore; the
// `before=5` page returns older lines. Tapping load-earlier must PREPEND the
// older page while keeping the newest tail lines visible.
function mountPaged() {
  server.use(
    http.get('https://srv/api/mobile/me', () =>
      HttpResponse.json({
        id: 1,
        username: 'admin',
        email: null,
        displayName: null,
        role: 'admin',
      }),
    ),
    http.get('https://srv/api/audit/logs/files', () =>
      HttpResponse.json({ files: [{ name: 'newest.log', sizeBytes: 20, mtime: 200 }] }),
    ),
    http.get('https://srv/api/audit/logs/files/newest.log', ({ request }) => {
      const url = new URL(request.url);
      const before = url.searchParams.get('before');
      if (before == null) {
        // The live tail page (no `before`).
        return HttpResponse.json({
          lines: ['tail-newest-1', 'tail-newest-2'],
          totalBytes: 2,
          hasMore: true,
          nextBefore: 5,
        });
      }
      if (before === '5') {
        // The first older page.
        return HttpResponse.json({
          lines: ['older-A', 'older-B'],
          totalBytes: 2,
          hasMore: false,
          nextBefore: 0,
        });
      }
      return HttpResponse.json({ lines: [], totalBytes: 0, hasMore: false, nextBefore: 0 });
    }),
  );
}

it('load earlier prepends the older page while keeping the newest tail lines', async () => {
  mountPaged();
  await act(async () => {
    await renderScreen();
  });

  // Tail lines render first.
  await waitFor(() => expect(screen.getByText('tail-newest-1')).toBeTruthy());
  expect(screen.getByText('tail-newest-2')).toBeTruthy();

  // Page back.
  await act(async () => {
    await fireEvent.press(screen.getByTestId('log-load-earlier'));
  });

  // Older lines now visible AND the newest tail lines are still present.
  await waitFor(() => expect(screen.getByText('older-A')).toBeTruthy());
  expect(screen.getByText('older-B')).toBeTruthy();
  expect(screen.getByText('tail-newest-1')).toBeTruthy();
  expect(screen.getByText('tail-newest-2')).toBeTruthy();
});

it('Live polling follows the tail (no before=) after paging back', async () => {
  // Record EVERY request to the log file (tail + historical) plus the tail-only
  // subset, so we can prove the poll targets the tail, not the page we paged to.
  const requests: string[] = [];
  const allRequests: string[] = [];
  mountPaged();
  server.use(
    http.get('https://srv/api/mobile/me', () =>
      HttpResponse.json({
        id: 1,
        username: 'admin',
        email: null,
        displayName: null,
        role: 'admin',
      }),
    ),
    http.get('https://srv/api/audit/logs/files', () =>
      HttpResponse.json({ files: [{ name: 'newest.log', sizeBytes: 20, mtime: 200 }] }),
    ),
    http.get('https://srv/api/audit/logs/files/newest.log', ({ request }) => {
      allRequests.push(request.url);
      const before = new URL(request.url).searchParams.get('before');
      if (before == null) {
        requests.push(request.url);
        return HttpResponse.json({
          lines: ['tail-newest-1', 'tail-newest-2'],
          totalBytes: 2,
          hasMore: true,
          nextBefore: 5,
        });
      }
      return HttpResponse.json({
        lines: ['older-A', 'older-B'],
        totalBytes: 2,
        hasMore: false,
        nextBefore: 0,
      });
    }),
  );

  await act(async () => {
    await renderScreen();
  });
  await waitFor(() => expect(screen.getByText('tail-newest-1')).toBeTruthy());

  // Page back to the historical page first.
  await act(async () => {
    await fireEvent.press(screen.getByTestId('log-load-earlier'));
  });
  await waitFor(() => expect(screen.getByText('older-A')).toBeTruthy());

  // Switch to fake timers ONLY now (initial render + paging done with real
  // microtasks so MSW resolved cleanly), then drive the 3s poll interval.
  // Paging back paused Live; turning it on again fetches the tail right away.
  expect(screen.getByText('Paused')).toBeTruthy();
  jest.useFakeTimers();
  try {
    const tailCountBefore = requests.length;
    const totalBefore = allRequests.length;
    await act(async () => {
      await fireEvent.press(screen.getByTestId('log-live-toggle'));
    });
    await act(async () => {
      jest.advanceTimersByTime(3000);
      await Promise.resolve();
    });
    await waitFor(() => expect(requests.length).toBeGreaterThan(tailCountBefore));

    // The poll added ONLY tail requests — no new historical (before=) request.
    const newRequests = allRequests.slice(totalBefore);
    expect(newRequests.length).toBeGreaterThan(0);
    expect(newRequests.every((u) => !new URL(u).searchParams.has('before'))).toBe(true);
  } finally {
    jest.useRealTimers();
  }
});

it('renders the split layout on tablet landscape', async () => {
  // Force landscape via the mocked `useLayout` (same lever as the other tablet
  // integration tests, which fake the window dimensions / layout).
  mockLayoutOverride = { twoPane: true, isTablet: true };
  try {
    mountFiles();
    await act(async () => {
      await renderScreen();
    });
    await waitFor(() => expect(screen.getByTestId('logs-split')).toBeTruthy());
    expect(screen.getByTestId('logs-split-left')).toBeTruthy();
    expect(screen.getByTestId('logs-split-right')).toBeTruthy();
  } finally {
    mockLayoutOverride = null;
  }
});

it('the file list in the split ends clear of the audiobook mini player', async () => {
  mockLayoutOverride = { twoPane: true, isTablet: true };
  try {
    mountFiles();
    await act(async () => {
      await render(
        <ThemeProvider>
          <AuthProvider>
            <QueryClientProvider client={new QueryClient()}>
              <TabBarInsetProvider value={{ overlay: 98 }}>
                <Logs />
              </TabBarInsetProvider>
            </QueryClientProvider>
          </AuthProvider>
        </ThemeProvider>,
      );
    });
    await waitFor(() => expect(screen.getByTestId('logs-list-scroll')).toBeTruthy());
    expect(
      StyleSheet.flatten(screen.getByTestId('logs-list-scroll').props.contentContainerStyle)
        .paddingBottom,
    ).toBe(98 + 16);
  } finally {
    mockLayoutOverride = null;
  }
});

it('inside the tablet settings pane it is one panel with the file picker, not the split', async () => {
  mockLayoutOverride = { twoPane: true, isTablet: true };
  try {
    mountFiles();
    await act(async () => {
      await renderScreen(true);
    });
    await waitFor(() => expect(screen.getByTestId('log-file-picker')).toBeTruthy());
    expect(screen.queryByTestId('logs-split')).toBeNull();
    expect(screen.getByTestId('pane-header-title').props.children).toBe('Logs');
  } finally {
    mockLayoutOverride = null;
  }
});
