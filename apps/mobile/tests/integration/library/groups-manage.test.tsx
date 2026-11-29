import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import Library from '@/screens/library/LibraryHome';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { useLibraryFilter } from '@/state/libraryFilterStore';
import { server } from '../../mocks/server';
import { fixtureSeries } from '../../mocks/fixtures';

jest.mock('@/auth/token-store', () => ({
  tokenStore: {
    load: jest.fn().mockResolvedValue({
      serverUrl: 'https://srv',
      token: 't',
      refreshToken: 'r',
      expiresAt: '2026-08-25T00:00:00Z',
      certFingerprint: null,
    }),
    save: jest.fn(),
    clear: jest.fn(),
  },
}));

const BASE = 'https://srv';

interface MockGroup {
  id: number;
  name: string;
  parentId: number | null;
  path: string;
  seriesCount: number;
  subgroupCount: number;
}

// Stateful groups so create → list and delete → list reflect across refetches.
let groups: MockGroup[] = [];
let nextId = 100;

beforeEach(() => {
  useLibraryFilter.getState().reset();
  groups = [
    { id: 1, name: 'Shonen', parentId: null, path: 'Shonen', seriesCount: 2, subgroupCount: 1 },
    {
      id: 2,
      name: 'Classics',
      parentId: 1,
      path: 'Shonen / Classics',
      seriesCount: 1,
      subgroupCount: 0,
    },
  ];
  server.use(
    http.get(`${BASE}/api/library/groups`, () => HttpResponse.json({ groups })),
    http.post(`${BASE}/api/library/groups`, async ({ request }) => {
      const body = (await request.json()) as { name: string; parentId?: number };
      const parent = body.parentId != null ? groups.find((g) => g.id === body.parentId) : undefined;
      const created: MockGroup = {
        id: nextId++,
        name: body.name,
        parentId: parent?.id ?? null,
        path: parent ? `${parent.path} / ${body.name}` : body.name,
        seriesCount: 0,
        subgroupCount: 0,
      };
      groups = [...groups, created];
      return HttpResponse.json(created, { status: 201 });
    }),
    http.delete(`${BASE}/api/library/groups/:id`, ({ params }) => {
      const id = Number(params.id);
      const doomed = new Set<number>([id]);
      // Naive descendant sweep — fine for the two-level fixture.
      for (const g of groups) if (g.parentId !== null && doomed.has(g.parentId)) doomed.add(g.id);
      const deletedGroups = groups.filter((g) => doomed.has(g.id)).length;
      groups = groups.filter((g) => !doomed.has(g.id));
      return HttpResponse.json({ deletedGroups, deletedSeries: 2 });
    }),
    http.get(`${BASE}/api/series`, () =>
      HttpResponse.json({ rows: fixtureSeries, total: fixtureSeries.length, page: 1, limit: 50 }),
    ),
  );
});

function wrap() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <Library />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

it('the More menu offers Rename all to admins and opens its preview', async () => {
  await wrap();
  await waitFor(() => expect(screen.getByTestId('library-more')).toBeTruthy(), {
    timeout: 15_000,
  });
  await fireEvent.press(screen.getByTestId('library-more'));
  await waitFor(() => expect(screen.getByTestId('library-action-rename-all')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('library-action-rename-all'));
  await waitFor(() => expect(screen.getByTestId('rename-all-sheet')).toBeTruthy(), {
    timeout: 5_000,
  });
});

it('creates a group from the More menu and a subgroup from the group actions', async () => {
  await wrap();
  await waitFor(() => expect(screen.getByTestId('group-row-1')).toBeTruthy(), {
    timeout: 15_000,
  });

  // Root: More (admin) -> New group opens the name sheet with the root context.
  await fireEvent.press(screen.getByTestId('library-more'));
  await waitFor(() => expect(screen.getByTestId('library-action-new-group')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('library-action-new-group'));
  await waitFor(() => expect(screen.getByTestId('create-group-input')).toBeTruthy());
  expect(screen.getByText('In Library root')).toBeTruthy();

  // A duplicate sibling name is caught before the server.
  await fireEvent.changeText(screen.getByTestId('create-group-input'), 'shonen');
  expect(screen.getByTestId('create-group-error')).toBeTruthy();
  expect(screen.getByTestId('create-group-confirm')).toBeDisabled();

  await fireEvent.changeText(screen.getByTestId('create-group-input'), 'Romance');
  expect(screen.getByText('7/40')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('create-group-confirm'));

  // The invalidated list refetches and the new card appears.
  await waitFor(() => expect(screen.getByTestId('group-row-100')).toBeTruthy());

  // Inside a group the header actions offer New subgroup, scoped to it.
  await fireEvent.press(screen.getByTestId('group-row-1'));
  await waitFor(() => expect(screen.getByTestId('btn-group-actions')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('btn-group-actions'));
  await waitFor(() => expect(screen.getByTestId('group-action-subgroup')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('group-action-subgroup'));
  await waitFor(() => expect(screen.getByText('In Shonen')).toBeTruthy());
}, 30_000);

it('long-press -> actions sheet -> typed-name delete removes the card', async () => {
  await wrap();
  await waitFor(() => expect(screen.getByTestId('group-row-1')).toBeTruthy(), {
    timeout: 15_000,
  });

  await fireEvent(screen.getByTestId('group-row-1'), 'longPress');
  await waitFor(() => expect(screen.getByTestId('group-action-delete')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('group-action-delete'));
  await waitFor(() => expect(screen.getByTestId('delete-group-input')).toBeTruthy());
  // Shonen subtree: 1 subgroup, 2 recursive series -> typed-name gate.
  expect(screen.getByText(/from your library\. Files on disk are not touched\./)).toBeTruthy();
  expect(screen.getByTestId('delete-group-confirm')).toBeDisabled();

  await fireEvent.changeText(screen.getByTestId('delete-group-input'), 'Shonen');
  await fireEvent.press(screen.getByTestId('delete-group-confirm'));

  await waitFor(() => expect(screen.queryByTestId('group-row-1')).toBeNull());
}, 30_000);

it('actions sheet rename flows through to the renamed card', async () => {
  server.use(
    http.patch(`${BASE}/api/library/groups/:id`, async ({ params, request }) => {
      const body = (await request.json()) as { name: string };
      groups = groups.map((g) =>
        g.id === Number(params.id) ? { ...g, name: body.name, path: body.name } : g,
      );
      return HttpResponse.json(groups.find((g) => g.id === Number(params.id)));
    }),
  );
  await wrap();
  await waitFor(() => expect(screen.getByTestId('group-row-1')).toBeTruthy(), {
    timeout: 15_000,
  });

  await fireEvent(screen.getByTestId('group-row-1'), 'longPress');
  await waitFor(() => expect(screen.getByTestId('group-action-rename')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('group-action-rename'));

  await waitFor(() => expect(screen.getByTestId('rename-group-input')).toBeTruthy());
  expect(screen.getByTestId('rename-group-input').props.value).toBe('Shonen');
  await fireEvent.changeText(screen.getByTestId('rename-group-input'), 'Shounen');
  await fireEvent.press(screen.getByTestId('rename-group-confirm'));

  await waitFor(() => expect(screen.getByText('Shounen')).toBeTruthy());
}, 30_000);

it('members get no group management', async () => {
  server.use(
    http.get(`${BASE}/api/mobile/me`, () =>
      HttpResponse.json({ id: 2, username: 'm', email: null, displayName: null, role: 'user' }),
    ),
  );
  await wrap();
  await waitFor(() => expect(screen.getByTestId('group-row-1')).toBeTruthy(), {
    timeout: 15_000,
  });
  expect(screen.queryByTestId('library-more')).toBeNull();
  await fireEvent(screen.getByTestId('group-row-1'), 'longPress');
  expect(screen.queryByTestId('group-action-delete')).toBeNull();
  await fireEvent.press(screen.getByTestId('group-row-1'));
  await waitFor(() => expect(screen.getByTestId('group-back-chip')).toBeTruthy());
  expect(screen.queryByTestId('btn-group-actions')).toBeNull();
}, 30_000);
