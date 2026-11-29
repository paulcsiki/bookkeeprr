/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { apiFetch } from '@/lib/api-fetch';
import { stubElementHeight } from '../../helpers/stub-layout';
import { AuditEventsTable } from '@/app/(app)/settings/audit/AuditEventsTable';

function row(overrides: Record<string, unknown>): never {
  return {
    id: 1,
    timestamp: new Date(1700000000000),
    actorKind: 'user',
    actorUserId: 1,
    actorUsername: 'admin',
    action: 'auth.login_success',
    targetKind: null,
    targetId: null,
    metadataJson: null,
    peerIp: null,
    clientIp: null,
    userAgent: null,
    ...overrides,
  } as never;
}

vi.mock('@/lib/api-fetch', () => ({ apiFetch: vi.fn() }));
const mockFetch = apiFetch as unknown as ReturnType<typeof vi.fn>;

stubElementHeight(600);

/** Server replies: every call returns these rows and total. */
function serve(rows: unknown[], total = rows.length): void {
  mockFetch.mockImplementation(
    async () =>
      new Response(JSON.stringify({ rows, total }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
  );
}

function lastUrl(): URL {
  const calls = mockFetch.mock.calls;
  return new URL(String(calls[calls.length - 1]![0]), 'http://localhost');
}

describe('AuditEventsTable', () => {
  it('renders rows from initial props', () => {
    render(<AuditEventsTable initialRows={[row({})]} initialTotal={1} />);
    expect(screen.getByText('auth.login_success')).toBeTruthy();
    expect(screen.getByText('admin')).toBeTruthy();
  });

  it('expands a row to reveal the full metadata property list', () => {
    render(
      <AuditEventsTable
        initialRows={[
          row({
            metadataJson: JSON.stringify({
              changedFields: ['title', 'status'],
              reason: 'manual edit',
              extra: { nested: true },
            }),
          }),
        ]}
        initialTotal={1}
      />,
    );

    const toggle = screen.getByRole('button', { name: 'Expand details' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(toggle);

    const expanded = screen.getByRole('button', { name: 'Collapse details' });
    expect(expanded.getAttribute('aria-expanded')).toBe('true');
    // Full dump shows the nested object value as compact JSON. (Preview also
    // renders it, so both the compact + expanded copies are present.)
    expect(screen.getAllByText('{"nested":true}').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('manual edit').length).toBeGreaterThanOrEqual(1);

    fireEvent.click(expanded);
    expect(
      screen.getByRole('button', { name: 'Expand details' }).getAttribute('aria-expanded'),
    ).toBe('false');
  });

  const mixed = [
    row({ id: 1, action: 'auth.login_success', actorUsername: 'alice' }),
    row({
      id: 2,
      action: 'settings.update',
      actorUsername: 'bob',
      targetKind: 'settings',
      targetId: 'housekeeping-jobs',
    }),
    row({ id: 3, action: 'series.create', actorUsername: 'carol' }),
  ];

  beforeEach(() => {
    mockFetch.mockReset();
  });
  afterEach(cleanup);

  it('filters by event type on the server, API keys under Sign-in', async () => {
    serve([row({ id: 9, action: 'apikey.create', actorUsername: 'dave' })], 1);
    render(<AuditEventsTable initialRows={mixed} initialTotal={3} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Sign-in' }));
    await waitFor(() => expect(screen.getByText('apikey.create')).toBeTruthy());
    const prefixes = lastUrl().searchParams.get('actionPrefix')!.split(',');
    expect(prefixes).toContain('auth.');
    expect(prefixes).toContain('apikey.');
    expect(lastUrl().searchParams.get('before')).toBeNull();
    expect(screen.queryByText('series.create')).toBeNull();
    expect(screen.getByText(/Showing 1 of 1 matching events/)).toBeTruthy();
  });

  it('searches on the server so older events are findable', async () => {
    serve([row({ id: 77, action: 'series.create', actorUsername: 'carol' })], 1);
    render(<AuditEventsTable initialRows={mixed} initialTotal={3} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Search audit log' }), {
      target: { value: 'carol' },
    });
    await waitFor(() => expect(lastUrl().searchParams.get('q')).toBe('carol'));
    await waitFor(() => expect(screen.queryByText('settings.update')).toBeNull());
    expect(screen.getByText('series.create')).toBeTruthy();
  });

  it('filters to one action or an action family', async () => {
    serve([]);
    render(<AuditEventsTable initialRows={mixed} initialTotal={3} />);
    const action = screen.getByRole('combobox', { name: 'Action' });
    fireEvent.change(action, { target: { value: 'apikey.*' } });
    fireEvent.submit(action.closest('form')!);
    await waitFor(() => expect(lastUrl().searchParams.get('actionPrefix')).toBe('apikey.'));
    expect(lastUrl().searchParams.get('action')).toBeNull();
    fireEvent.change(action, { target: { value: 'auth.login_failure' } });
    fireEvent.submit(action.closest('form')!);
    await waitFor(() => expect(lastUrl().searchParams.get('action')).toBe('auth.login_failure'));
    expect(await screen.findByText('No events match.')).toBeTruthy();
  });

  it('loads older events page by page with a cursor, not an offset', async () => {
    // New events arrived since the first page: the server's total grew, but
    // the cursor keeps the next page strictly older than what is shown.
    serve([row({ id: 50, action: 'user.create' })], 6);
    const last = mixed[mixed.length - 1] as unknown as { id: number; timestamp: Date };
    render(<AuditEventsTable initialRows={mixed} initialTotal={4} />);
    fireEvent.click(screen.getByRole('button', { name: 'Load older events' }));
    await waitFor(() => expect(screen.getByText('user.create')).toBeTruthy());
    expect(lastUrl().searchParams.get('offset')).toBeNull();
    expect(lastUrl().searchParams.get('before')).toBe(
      `${new Date(last.timestamp).getTime()}:${last.id}`,
    );
    expect(screen.getByText('settings.update')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Load older events' })).toBeNull();
  });

  it('an action family narrows the event type instead of replacing it', async () => {
    serve([]);
    render(<AuditEventsTable initialRows={mixed} initialTotal={3} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Settings' }));
    await waitFor(() => expect(lastUrl().searchParams.get('actionPrefix')).toContain('indexer.'));
    const action = screen.getByRole('combobox', { name: 'Action' });
    // Inside the type: just the family.
    fireEvent.change(action, { target: { value: 'indexer.*' } });
    fireEvent.submit(action.closest('form')!);
    await waitFor(() => expect(lastUrl().searchParams.get('actionPrefix')).toBe('indexer.'));
    // Broader than some of the type's prefixes: keep only the type's ones under it.
    fireEvent.change(action, { target: { value: 'settings*' } });
    fireEvent.submit(action.closest('form')!);
    await waitFor(() => expect(lastUrl().searchParams.get('actionPrefix')).toBe('settings.'));
    // Outside the type: nothing can match, so no request and an empty list.
    const calls = mockFetch.mock.calls.length;
    fireEvent.change(action, { target: { value: 'apikey.*' } });
    fireEvent.submit(action.closest('form')!);
    expect(await screen.findByText('No events match.')).toBeTruthy();
    expect(mockFetch.mock.calls.length).toBe(calls);
  });
});
