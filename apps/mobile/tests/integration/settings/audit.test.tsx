import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Audit from '@/screens/settings/Audit';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { server } from '../../mocks/server';
import { fixtureAuditEvents } from '../../mocks/fixtures';
import { http, HttpResponse } from 'msw';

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

const me = (role: 'admin' | 'user') =>
  http.get('https://srv/api/mobile/me', () =>
    HttpResponse.json({ id: 1, username: 'admin', email: null, displayName: null, role }),
  );

function renderAudit() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <Audit />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

const press = async (id: string) => {
  const el = await screen.findByTestId(id);
  await act(async () => {
    await fireEvent.press(el);
  });
};

beforeEach(() => {
  server.use(me('admin'));
});

it('lists events with a count and the verb badges', async () => {
  await renderAudit();
  await screen.findByTestId('audit-row-1');
  expect(
    screen.getByText(`Showing ${fixtureAuditEvents.length} of ${fixtureAuditEvents.length} events`),
  ).toBeTruthy();
  expect(within(screen.getByTestId('audit-row-1')).getByText('CREATE')).toBeTruthy();
  expect(within(screen.getByTestId('audit-row-2')).getByText('UPDATE')).toBeTruthy();
  expect(within(screen.getByTestId('audit-row-3')).getByText('LOGIN')).toBeTruthy();
  // The failed sign-in carries the warning marker instead of a verb.
  expect(within(screen.getByTestId('audit-row-7')).queryByText('LOGIN')).toBeNull();
});

it('the Sign-ins chip asks the server for logins only', async () => {
  const seen: string[] = [];
  server.use(
    http.get('https://srv/api/mobile/audit/events', ({ request }) => {
      seen.push(new URL(request.url).searchParams.get('filter') ?? '');
      return HttpResponse.json({ rows: fixtureAuditEvents, total: fixtureAuditEvents.length });
    }),
  );
  await renderAudit();
  await screen.findByTestId('audit-row-1');
  await press('audit-filter-logins');
  await waitFor(() => expect(seen).toContain('logins'));
});

it('tapping a row expands the actor, target, time and change; tapping again folds it', async () => {
  await renderAudit();
  await press('audit-row-1');
  const detail = within(await screen.findByTestId('audit-detail-1'));
  expect(detail.getByText('sofia · Member')).toBeTruthy();
  expect(detail.getByText('series:vinland-saga')).toBeTruthy();
  expect(detail.getByText('+ monitored')).toBeTruthy();
  await press('audit-row-1');
  expect(screen.queryByTestId('audit-detail-1')).toBeNull();
});

it('search narrows the loaded events by action, person or target', async () => {
  await renderAudit();
  await screen.findByTestId('audit-row-1');
  await act(async () => {
    await fireEvent.changeText(screen.getByTestId('audit-search'), 'nyaa');
  });
  expect(screen.getByTestId('audit-row-4')).toBeTruthy();
  expect(screen.queryByTestId('audit-row-1')).toBeNull();
  expect(screen.getByText(`1 of ${fixtureAuditEvents.length} loaded events match`)).toBeTruthy();
  await act(async () => {
    await fireEvent.changeText(screen.getByTestId('audit-search'), 'zzz-nothing');
  });
  expect(screen.getByText('No events match.')).toBeTruthy();
  await press('audit-search-clear');
  expect(screen.getByTestId('audit-row-1')).toBeTruthy();
});

it('Load older events fetches the next page with the cursor and appends it', async () => {
  const cursors: Array<string | null> = [];
  server.use(
    http.get('https://srv/api/mobile/audit/events', ({ request }) => {
      const cursor = new URL(request.url).searchParams.get('cursor');
      cursors.push(cursor);
      return cursor === null
        ? HttpResponse.json({ rows: fixtureAuditEvents.slice(0, 3), total: 7, nextCursor: '3' })
        : HttpResponse.json({ rows: fixtureAuditEvents.slice(3), total: 7 });
    }),
  );
  await renderAudit();
  await screen.findByTestId('audit-row-3');
  expect(screen.queryByTestId('audit-row-4')).toBeNull();
  expect(screen.getByText('Showing 3 of 7 events')).toBeTruthy();
  await press('audit-load-older');
  await screen.findByTestId('audit-row-7');
  expect(cursors).toEqual([null, '3']);
  expect(screen.getByText('Showing 7 of 7 events')).toBeTruthy();
  // Nothing further to load.
  expect(screen.getByText('No older events')).toBeTruthy();
  expect(screen.getByTestId('audit-load-older').props.accessibilityState.disabled).toBe(true);
});

// MP-11: the server filters Errors / Writes before paging, so a filter pages
// through its own matches with the server's cursor and total. The cursor is
// opaque (`k:<ms>:<id>` today, an offset on older servers): never parsed.
it('the Errors filter pages its own matches with the cursor', async () => {
  const seen: Array<{ filter: string | null; cursor: string | null }> = [];
  server.use(
    http.get('https://srv/api/mobile/audit/events', ({ request }) => {
      const qs = new URL(request.url).searchParams;
      seen.push({ filter: qs.get('filter'), cursor: qs.get('cursor') });
      if (qs.get('filter') !== 'errors') {
        return HttpResponse.json({ rows: fixtureAuditEvents, total: 60 });
      }
      return qs.get('cursor') === null
        ? HttpResponse.json({
            rows: [fixtureAuditEvents[6]],
            total: 2,
            nextCursor: 'k:1764000000000:7',
          })
        : HttpResponse.json({ rows: [fixtureAuditEvents[3]], total: 2 });
    }),
  );
  await renderAudit();
  await screen.findByTestId('audit-row-1');
  await press('audit-filter-errors');
  await screen.findByTestId('audit-row-7');
  expect(screen.getByText('Showing 1 of 2 events')).toBeTruthy();
  await press('audit-load-older');
  await screen.findByTestId('audit-row-4');
  expect(seen.filter((x) => x.filter === 'errors')).toEqual([
    { filter: 'errors', cursor: null },
    // The opaque cursor goes back exactly as the server sent it.
    { filter: 'errors', cursor: 'k:1764000000000:7' },
  ]);
  expect(screen.getByText('Showing 2 of 2 events')).toBeTruthy();
});

it('a search with no loaded match points at older events while there are more', async () => {
  server.use(
    http.get('https://srv/api/mobile/audit/events', () =>
      HttpResponse.json({ rows: fixtureAuditEvents.slice(0, 2), total: 9, nextCursor: '2' }),
    ),
  );
  await renderAudit();
  await screen.findByTestId('audit-row-1');
  await act(async () => {
    await fireEvent.changeText(screen.getByTestId('audit-search'), 'zzz-nothing');
  });
  expect(screen.getByText(/Load older events to search further back/)).toBeTruthy();
  expect(screen.getByTestId('audit-load-older').props.accessibilityState.disabled).toBe(false);
});

it('says so when the filter matches nothing', async () => {
  server.use(
    http.get('https://srv/api/mobile/audit/events', () =>
      HttpResponse.json({ rows: [], total: 0 }),
    ),
  );
  await renderAudit();
  expect(await screen.findByTestId('audit-empty')).toBeTruthy();
});

it('a failed load offers a retry', async () => {
  server.use(
    http.get('https://srv/api/mobile/audit/events', () => HttpResponse.json({}, { status: 500 })),
  );
  await renderAudit();
  expect(await screen.findByTestId('audit-error')).toBeTruthy();
  expect(screen.getByTestId('audit-retry')).toBeTruthy();
});

it('a non-admin sees the administrator note and no events', async () => {
  server.use(me('user'));
  await renderAudit();
  expect(await screen.findByTestId('audit-readonly-note')).toBeTruthy();
  expect(screen.queryByTestId('audit-row-1')).toBeNull();
});
