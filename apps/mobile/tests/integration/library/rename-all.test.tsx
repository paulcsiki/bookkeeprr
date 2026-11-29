/**
 * Library > Rename all (admin): dry-run preview, then Apply starts the
 * background job; a second run while one is going says so.
 */
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react-native';
import { http, HttpResponse } from 'msw';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { useToasts } from '@/state/toastStore';
import { RenameAllSheet } from '@/features/library/RenameAllSheet';
import { moreMenuGroups } from '@/features/library/tablet/model';
import { server } from '../../mocks/server';

const BASE = 'https://srv';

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

const PREVIEW = {
  series: [
    {
      seriesId: 1,
      title: 'Vinland Saga',
      folder: { current: '/m/vs', proposed: '/m/Vinland Saga', changed: true },
      files: [{ libraryFileId: 5, currentPath: '/m/vs/1.cbz', proposedPath: '/m/V/v01.cbz' }],
    },
    {
      seriesId: 2,
      title: 'Berserk',
      folder: { current: '/m/b', proposed: '/m/b', changed: false },
      files: [
        { libraryFileId: 6, currentPath: '/m/b/1.cbz', proposedPath: '/m/b/v01.cbz' },
        { libraryFileId: 7, currentPath: '/m/b/2.cbz', proposedPath: '/m/b/v02.cbz' },
      ],
    },
  ],
  seriesChanged: 2,
  totalChanges: 4,
};

function renderSheet(onClose = jest.fn()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <RenameAllSheet open onClose={onClose} />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

beforeEach(() => useToasts.setState({ toasts: [] }));

it('previews every series with changes, then Apply starts the job', async () => {
  let posted = 0;
  server.use(
    http.get(`${BASE}/api/library/rename-all`, () => HttpResponse.json(PREVIEW)),
    http.post(`${BASE}/api/library/rename-all`, () => {
      posted++;
      return HttpResponse.json({ jobId: 9 }, { status: 202 });
    }),
  );
  const onClose = jest.fn();
  await renderSheet(onClose);
  await waitFor(() => expect(screen.getByTestId('rename-all-row-1')).toBeTruthy());
  expect(screen.getByTestId('rename-all-row-2')).toHaveTextContent('Berserk2');
  expect(screen.getByTestId('rename-all-summary')).toHaveTextContent('4 changes across 2 series.');
  await fireEvent.press(screen.getByTestId('rename-all-apply'));
  await waitFor(() => expect(posted).toBe(1));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(useToasts.getState().toasts.at(-1)?.message).toBe('Renaming in the background');
});

it('a rename already running says so', async () => {
  server.use(
    http.get(`${BASE}/api/library/rename-all`, () => HttpResponse.json(PREVIEW)),
    http.post(`${BASE}/api/library/rename-all`, () =>
      HttpResponse.json({ error: 'in progress', existingJobId: 3 }, { status: 409 }),
    ),
  );
  await renderSheet();
  await waitFor(() => expect(screen.getByTestId('rename-all-apply')).toBeTruthy());
  await waitFor(() =>
    expect(screen.getByTestId('rename-all-apply').props.accessibilityState.disabled).toBe(false),
  );
  await fireEvent.press(screen.getByTestId('rename-all-apply'));
  await waitFor(() =>
    expect(useToasts.getState().toasts.at(-1)?.message).toBe('A rename is already running'),
  );
});

it('nothing to rename: says so and Apply stays off', async () => {
  server.use(
    http.get(`${BASE}/api/library/rename-all`, () =>
      HttpResponse.json({ series: [], seriesChanged: 0, totalChanges: 0 }),
    ),
  );
  await renderSheet();
  await waitFor(() => expect(screen.getByTestId('rename-all-none')).toBeTruthy());
  expect(screen.getByTestId('rename-all-apply').props.accessibilityState.disabled).toBe(true);
});

it('the tablet library menu offers Rename all when wired', () => {
  const onRenameAll = jest.fn();
  const items = moreMenuGroups({ onNewGroup: jest.fn(), onImport: jest.fn(), onRenameAll }).flat();
  const item = items.find((i) => i.id === 'rename-all');
  expect(item?.label).toBe('Rename all');
  item?.onPress();
  expect(onRenameAll).toHaveBeenCalled();
});

it('scrolls a long list while Apply stays on screen', async () => {
  // Device check: on a phone 12 rows pushed Apply below the sheet's height,
  // with no way to scroll to it.
  server.use(http.get(`${BASE}/api/library/rename-all`, () => HttpResponse.json(PREVIEW)));
  await renderSheet();
  await waitFor(() => expect(screen.getByTestId('rename-all-row-1')).toBeTruthy());
  const list = screen.getByTestId('rename-all-list');
  expect(list.type).toBe('RCTScrollView');
  expect(within(list).getByTestId('rename-all-row-2')).toBeTruthy();
  expect(within(list).queryByTestId('rename-all-apply')).toBeNull();
  expect(screen.getByTestId('rename-all-apply')).toBeTruthy();
});
