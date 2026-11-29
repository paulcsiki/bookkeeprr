/**
 * Move file (re-route): POST /api/library-files/{id}/reroute, one call per
 * file in order, stopping at the first error; the invalidation set; error
 * copy per status and code; a 403 never signs out.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react-native';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import {
  RerouteFailure,
  rerouteErrorCode,
  rerouteErrorMessage,
  rerouteErrorStatus,
  rerouteSourceGone,
  useRerouteFile,
} from '@/api/hooks/useRerouteFile';
import { ApiError } from '@/api/client';
import { server } from '../../mocks/server';

const mockSignOut = jest.fn();
jest.mock('@/auth/AuthContext', () => ({
  useAuth: () => ({
    state: {
      status: 'authenticated',
      creds: { serverUrl: 'https://srv', token: 't', refreshToken: 'r', certFingerprint: null },
    },
    signOut: mockSignOut,
  }),
}));

function setup() {
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const spy = jest.spyOn(qc, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return { qc, spy, wrapper };
}

const keys = (spy: jest.SpyInstance) =>
  spy.mock.calls.map((c) => JSON.stringify((c[0] as { queryKey: unknown }).queryKey));

beforeEach(() => mockSignOut.mockClear());

it('moves the file and refetches both series, library, Home and calendar', async () => {
  let body: unknown = null;
  server.use(
    http.post('https://srv/api/library-files/:id/reroute', async ({ request, params }) => {
      body = await request.json();
      return HttpResponse.json({
        oldPath: '/a',
        newPath: '/b',
        libraryFileId: Number(params.id),
        extra: 'ignored',
      });
    }),
  );
  const { spy, wrapper } = setup();
  const { result } = await renderHook(() => useRerouteFile(), { wrapper });
  let out: unknown;
  await act(async () => {
    out = await result.current.mutateAsync({
      fromSeriesId: 1,
      fileIds: [9],
      target: { seriesId: 2, volumeNumber: 1 },
    });
  });
  expect(body).toEqual({ seriesId: 2, volumeNumber: 1 });
  expect(out).toEqual([{ oldPath: '/a', newPath: '/b', libraryFileId: 9 }]);
  expect(keys(spy)).toEqual(
    expect.arrayContaining([
      '["series",1]',
      '["series",2]',
      '["series-chapters",1]',
      '["series-chapters",2]',
      '["library"]',
      '["dashboard"]',
      '["calendar"]',
    ]),
  );
});

it('moves several files one at a time and stops at the first error', async () => {
  const calls: string[] = [];
  server.use(
    http.post('https://srv/api/library-files/:id/reroute', ({ params }) => {
      calls.push(String(params.id));
      if (params.id === '12')
        return HttpResponse.json(
          { error: 'destination exists', code: 'destination-exists' },
          { status: 409 },
        );
      return HttpResponse.json({ oldPath: '/a', newPath: '/b', libraryFileId: Number(params.id) });
    }),
  );
  const { wrapper } = setup();
  const { result } = await renderHook(() => useRerouteFile(), { wrapper });
  let caught: unknown = null;
  await act(async () => {
    await result.current
      .mutateAsync({
        fromSeriesId: 1,
        fileIds: [11, 12, 13],
        target: { seriesId: 1, chapterNumber: '4.5' },
      })
      .catch((e: unknown) => {
        caught = e;
      });
  });
  expect(calls).toEqual(['11', '12']);
  expect(caught).toBeInstanceOf(RerouteFailure);
  expect((caught as RerouteFailure).moved.map((m) => m.libraryFileId)).toEqual([11]);
  expect((caught as RerouteFailure).failedFileId).toBe(12);
  expect(rerouteErrorMessage(caught)).toBe('A file is already at that spot. Pick another number.');
});

it('a 403 says only admins can move files and never signs out', async () => {
  server.use(
    http.post('https://srv/api/library-files/:id/reroute', () =>
      HttpResponse.json({ message: 'forbidden' }, { status: 403 }),
    ),
  );
  const { wrapper } = setup();
  const { result } = await renderHook(() => useRerouteFile(), { wrapper });
  let caught: unknown = null;
  await act(async () => {
    await result.current
      .mutateAsync({ fromSeriesId: 1, fileIds: [9], target: { seriesId: 1, volumeNumber: 2 } })
      .catch((e: unknown) => {
        caught = e;
      });
  });
  expect(rerouteErrorStatus(caught)).toBe(403);
  expect(rerouteErrorMessage(caught)).toBe('Only admins can move files.');
  expect(mockSignOut).not.toHaveBeenCalled();
});

it('maps every refusal to a sentence', () => {
  const e = (status: number, body: unknown) => new ApiError(status, body, 'x');
  expect(rerouteErrorMessage(e(409, { code: 'same-destination' }))).toBe(
    'The file is already there.',
  );
  expect(rerouteErrorMessage(e(400, { code: 'unit-not-allowed' }))).toBe(
    'Books and audiobooks have no chapters.',
  );
  expect(rerouteErrorMessage(e(404, { error: 'library file not found' }))).toBe(
    'This file or series no longer exists.',
  );
  expect(rerouteErrorMessage(e(500, { error: 'boom' }))).toBe('Couldn’t move the file. Try again.');
});

it('a missing source file asks for a scan, refetches the series and never signs out', async () => {
  server.use(
    http.post('https://srv/api/library-files/:id/reroute', () =>
      HttpResponse.json(
        { error: 'the file is missing on disk', code: 'source-missing' },
        { status: 404 },
      ),
    ),
  );
  const { spy, wrapper } = setup();
  const { result } = await renderHook(() => useRerouteFile(), { wrapper });
  let caught: unknown = null;
  await act(async () => {
    await result.current
      .mutateAsync({ fromSeriesId: 1, fileIds: [9], target: { seriesId: 2, volumeNumber: 1 } })
      .catch((e: unknown) => {
        caught = e;
      });
  });
  expect(rerouteErrorStatus(caught)).toBe(404);
  expect(rerouteErrorCode(caught)).toBe('source-missing');
  expect(rerouteErrorMessage(caught)).toBe(
    'This file is missing on the server. Run a library scan.',
  );
  expect(keys(spy)).toEqual(
    expect.arrayContaining([
      '["series",1]',
      '["series",2]',
      '["series-chapters",1]',
      '["series-chapters",2]',
      '["library"]',
      '["dashboard"]',
      '["calendar"]',
    ]),
  );
  expect(mockSignOut).not.toHaveBeenCalled();
});

it('a plain 404 has no code', () => {
  expect(rerouteErrorCode(new ApiError(404, { error: 'library file not found' }, 'x'))).toBeNull();
});

it('maps the not-found codes, keeping the plain-404 fallback for older servers', () => {
  const e = (status: number, body: unknown) => new ApiError(status, body, 'x');
  const fileGone = e(404, { error: 'library file not found', code: 'file-not-found' });
  const seriesGone = e(404, { error: 'target series not found', code: 'series-not-found' });
  const missing = e(404, { error: 'x', code: 'source-missing' });
  const plain = e(404, { error: 'library file not found' });
  expect(rerouteErrorMessage(fileGone)).toBe('This file no longer exists.');
  expect(rerouteErrorMessage(seriesGone)).toBe('That series no longer exists. Pick another.');
  expect(rerouteErrorMessage(plain)).toBe('This file or series no longer exists.');
  // Only a gone file (or an older server's plain 404) closes the sheet.
  expect(rerouteSourceGone(fileGone)).toBe(true);
  expect(rerouteSourceGone(plain)).toBe(true);
  expect(rerouteSourceGone(seriesGone)).toBe(false);
  expect(rerouteSourceGone(missing)).toBe(false);
  expect(rerouteSourceGone(e(409, { code: 'file-not-found' }))).toBe(false);
  expect(rerouteSourceGone(new RerouteFailure(fileGone, [], 9))).toBe(true);
});

it('a gone destination series also refetches the destination search', async () => {
  server.use(
    http.post('https://srv/api/library-files/:id/reroute', () =>
      HttpResponse.json(
        { error: 'target series not found', code: 'series-not-found' },
        { status: 404 },
      ),
    ),
  );
  const { spy, wrapper } = setup();
  const { result } = await renderHook(() => useRerouteFile(), { wrapper });
  await act(async () => {
    await result.current
      .mutateAsync({ fromSeriesId: 1, fileIds: [9], target: { seriesId: 2, volumeNumber: 1 } })
      .catch(() => undefined);
  });
  expect(keys(spy)).toContain('["library-search"]');
});

it('other refusals leave the destination search alone', async () => {
  server.use(
    http.post('https://srv/api/library-files/:id/reroute', () =>
      HttpResponse.json({ error: 'x', code: 'destination-exists' }, { status: 409 }),
    ),
  );
  const { spy, wrapper } = setup();
  const { result } = await renderHook(() => useRerouteFile(), { wrapper });
  await act(async () => {
    await result.current
      .mutateAsync({ fromSeriesId: 1, fileIds: [9], target: { seriesId: 2, volumeNumber: 1 } })
      .catch(() => undefined);
  });
  expect(keys(spy)).not.toContain('["library-search"]');
});
