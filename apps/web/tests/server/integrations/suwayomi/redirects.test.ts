import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  __resetSuwayomiForTests,
  fetchBinary,
  listSources,
  SuwayomiError,
} from '@/server/integrations/suwayomi';

const BASE = 'http://suwayomi.test:4567';
const UI = {
  baseUrl: BASE,
  authMode: 'ui_login' as const,
  username: 'reader',
  password: 'hunter2-secret',
};

type Call = { url: string; init: RequestInit };
let calls: Call[];
let handler: (url: string, init: RequestInit) => Response;

beforeEach(() => {
  __resetSuwayomiForTests();
  calls = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    calls.push({ url, init: init ?? {} });
    return handler(url, init ?? {});
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  __resetSuwayomiForTests();
});

const redirect = (status: number, location: string): Response =>
  new Response(null, { status, headers: { location } });

const gqlOk = (data: unknown): Response =>
  new Response(JSON.stringify({ data }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });

describe('Suwayomi requests never follow a redirect to another origin', () => {
  it('does not let fetch follow redirects on its own', async () => {
    handler = () => redirect(307, 'http://evil.test/api/graphql');
    await expect(listSources(UI)).rejects.toBeInstanceOf(SuwayomiError);
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) expect(c.init.redirect).toBe('manual');
  });

  it('a cross-origin 307 on login never resends the credentials', async () => {
    handler = (url) =>
      url.startsWith(BASE) ? redirect(307, 'http://evil.test/api/graphql') : gqlOk({});
    const err = await listSources(UI).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SuwayomiError);
    expect(calls.every((c) => c.url.startsWith(BASE))).toBe(true);
    const message = (err as Error).message;
    expect(message).toMatch(/redirect/i);
    expect(message).not.toContain('hunter2-secret');
    expect(message).not.toContain('evil.test');
  });

  it('a cross-origin redirect on a binary fetch is refused', async () => {
    handler = () => redirect(302, 'http://evil.test/page.png');
    const conn = { ...UI, authMode: 'basic' as const };
    await expect(fetchBinary(conn, '/api/v1/manga/1/chapter/1/page/0')).rejects.toBeInstanceOf(
      SuwayomiError,
    );
    expect(calls.every((c) => c.url.startsWith(BASE))).toBe(true);
  });

  it('a same-origin redirect is followed, keeping the method and body for 307/308', async () => {
    handler = (url) => {
      if (url === `${BASE}/api/graphql`) return redirect(308, `${BASE}/v2/api/graphql`);
      return gqlOk({ sources: { nodes: [] } });
    };
    const conn = { ...UI, authMode: 'none' as const };
    expect(await listSources(conn)).toEqual([]);
    expect(calls.map((c) => c.url)).toEqual([`${BASE}/api/graphql`, `${BASE}/v2/api/graphql`]);
    expect(calls[1]!.init.method).toBe('POST');
    expect(calls[1]!.init.body).toBe(calls[0]!.init.body);
  });
});
