/**
 * MA3-2: the deferred remove treats 404 (already gone) as removed, and never
 * sends a pending removal with a previous session's credentials.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { createElement, type ReactNode } from 'react';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import { AuthProvider } from '@/auth/AuthContext';
import { setLiveCreds } from '@/auth/live-session';
import { useToasts } from '@/state/toastStore';
import { UNDO_MS, useDeferredRemove, usePendingRemovals } from '@/api/hooks/useActivityActions';
import type { Download } from '@/api/schemas';

const CREDS = {
  serverUrl: 'https://srv',
  token: 't',
  refreshToken: 'r',
  expiresAt: '2999-01-01T00:00:00Z',
  certFingerprint: null,
};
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

const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const wrapper = ({ children }: { children: ReactNode }) =>
  createElement(AuthProvider, null, createElement(QueryClientProvider, { client: qc }, children));

const row = (id: number, hash: string) =>
  ({ id, qbtHash: hash, clientRef: null }) as unknown as Download;

let deletes: string[];
beforeEach(() => {
  deletes = [];
  useToasts.setState({ toasts: [] });
  usePendingRemovals.setState({ ids: new Set() });
  server.use(
    http.delete('https://srv/api/downloads/:ref', ({ params }) => {
      deletes.push(String(params.ref));
      return params.ref === 'gone'
        ? HttpResponse.json({ error: 'not found' }, { status: 404 })
        : HttpResponse.json({ ok: true });
    }),
  );
});

async function mountReady() {
  const hook = await renderHook(() => useDeferredRemove(), { wrapper });
  // AuthProvider resolves the saved credentials first.
  await waitFor(() => expect(() => hook.result.current).not.toThrow());
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  return hook;
}

it('a row the server already dropped (404) counts as removed', async () => {
  const { result } = await mountReady();
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  try {
    await act(async () => {
      result.current([row(1, 'a1'), row(2, 'gone')], { deleteFiles: false, label: '2' });
    });
    await act(async () => {
      jest.advanceTimersByTime(UNDO_MS + 50);
    });
  } finally {
    jest.useRealTimers();
  }
  await waitFor(() => expect(deletes.sort()).toEqual(['a1', 'gone']));
  await waitFor(() => expect(usePendingRemovals.getState().ids.size).toBe(0));
  expect(useToasts.getState().toasts.map((t) => t.message)).not.toContainEqual(
    expect.stringMatching(/Couldn't remove/),
  );
});

it('a removal pending when the session changes is dropped, not sent', async () => {
  const { result } = await mountReady();
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  try {
    await act(async () => {
      result.current([row(1, 'a1')], { deleteFiles: false, label: '1' });
    });
    // Signed in somewhere else inside the Undo window.
    setLiveCreds({ ...CREDS, serverUrl: 'https://other', token: 'u' });
    await act(async () => {
      jest.advanceTimersByTime(UNDO_MS + 50);
    });
  } finally {
    jest.useRealTimers();
    setLiveCreds(null);
  }
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
  expect(deletes).toEqual([]);
  expect(usePendingRemovals.getState().ids.size).toBe(0);
});
