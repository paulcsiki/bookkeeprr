import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { expectShape } from '../../helpers/assert-spec';
import { ErrorResponse, MessageResponse } from '@/server/openapi/schemas/common';
import { GET } from '@/app/api/suwayomi/thumbnail/route';
import {
  __resetSuwayomiForTests,
  __setSuwayomiFetcherForTests,
} from '@/server/integrations/suwayomi';
import { suwayomiSetting } from '@/server/db/settings/suwayomi';
import { insertUser } from '@/server/db/users';
import { issueMobileToken } from '@/server/mobile/tokens';
import { hashPassword } from '@/server/auth/password';

const ORIGIN = 'http://suwayomi:4567';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);

let h: SeedHandle;
let admin: Record<string, string>;
let user: Record<string, string>;
let fetched: string[];
let upstreamType: string | null;

async function bearerFor(
  username: string,
  role: 'admin' | 'user',
): Promise<Record<string, string>> {
  const u = await insertUser({
    username,
    passwordHash: await hashPassword('hunter22'),
    role,
    mustChangePassword: false,
  });
  const { token } = await issueMobileToken(u.id);
  return { authorization: `Bearer ${token}` };
}

async function configure(): Promise<void> {
  await suwayomiSetting.set({
    enabled: true,
    baseUrl: ORIGIN,
    authMode: 'none',
    username: '',
    password: '',
    preferredSources: [],
    maxEnqueuePerSeriesPerCycle: 5,
    maxConcurrentDownloads: 3,
  });
}

function call(u: string | null, headers: Record<string, string> = admin): Promise<Response> {
  const qs = u === null ? '' : `?u=${encodeURIComponent(u)}`;
  return GET(new Request(`http://t/api/suwayomi/thumbnail${qs}`, { headers }));
}

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  admin = await bearerFor('admin', 'admin');
  user = await bearerFor('bob', 'user');
  fetched = [];
  upstreamType = 'image/png';
  __setSuwayomiFetcherForTests(async (url) => {
    fetched.push(url);
    return {
      ok: true,
      status: 200,
      text: async () => '',
      arrayBuffer: async () => PNG.buffer as ArrayBuffer,
      headers: { get: (n: string) => (n.toLowerCase() === 'content-type' ? upstreamType : null) },
    };
  });
});
afterEach(() => {
  __resetSuwayomiForTests();
  h.cleanup();
});

describe('GET /api/suwayomi/thumbnail', () => {
  it('403 for non-admin', async () => {
    await configure();
    const res = await call('/api/v1/manga/1/thumbnail', user);
    expect(res.status).toBe(403);
    await expectShape(MessageResponse, res, 'GET /api/suwayomi/thumbnail');
  });

  it('409 when Suwayomi is not configured', async () => {
    const res = await call('/api/v1/manga/1/thumbnail');
    expect(res.status).toBe(409);
    await expectShape(ErrorResponse, res, 'GET /api/suwayomi/thumbnail');
  });

  it.each([
    ['graphql path', '/api/graphql'],
    ['page path', '/api/v1/manga/1/chapter/1/page/0'],
    ['other origin', 'http://evil.example/api/v1/manga/1/thumbnail'],
    ['configured origin, other path', `${ORIGIN}/api/graphql`],
    ['missing', null],
  ])('400 for %s', async (_n, u) => {
    await configure();
    const res = await call(u);
    expect(res.status).toBe(400);
    await expectShape(ErrorResponse, res, 'GET /api/suwayomi/thumbnail');
    expect(fetched).toEqual([]);
  });

  it('200 with bytes and upstream content-type for a path', async () => {
    await configure();
    const res = await call('/api/v1/manga/1/thumbnail');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('cache-control')).toBe('private, max-age=86400');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(PNG);
    expect(fetched).toEqual([`${ORIGIN}/api/v1/manga/1/thumbnail`]);
  });

  it('200 for the same path as an absolute URL on the configured origin', async () => {
    await configure();
    const res = await call(`${ORIGIN}/api/v1/manga/1/thumbnail?x=1`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(fetched).toEqual([`${ORIGIN}/api/v1/manga/1/thumbnail`]);
  });

  it('502 when upstream does not return an image', async () => {
    await configure();
    upstreamType = 'text/html';
    const res = await call('/api/v1/manga/1/thumbnail');
    expect(res.status).toBe(502);
    await expectShape(ErrorResponse, res, 'GET /api/suwayomi/thumbnail');
  });

  it('502 without leaking the URL when Suwayomi errors', async () => {
    await configure();
    __setSuwayomiFetcherForTests(async () => ({
      ok: false,
      status: 500,
      text: async () => '',
      arrayBuffer: async () => new ArrayBuffer(0),
    }));
    const res = await call('/api/v1/manga/1/thumbnail');
    expect(res.status).toBe(502);
    expect(JSON.stringify(await res.json())).not.toContain('suwayomi:4567');
  });

  describe('redirects (real fetcher, stubbed network)', () => {
    let hits: string[];
    afterEach(() => vi.unstubAllGlobals());

    function stubNetwork(routes: Record<string, string | null>): void {
      hits = [];
      __resetSuwayomiForTests(); // back to the real fetcher so redirects are handled
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) => {
          const url = new URL(String(input));
          hits.push(url.pathname);
          const location = routes[url.pathname];
          if (location) return new Response(null, { status: 302, headers: { location } });
          return new Response(PNG, { status: 200, headers: { 'content-type': 'image/png' } });
        }),
      );
    }

    it('502 when an allowed thumbnail redirects to a non-thumbnail path, which is never fetched', async () => {
      await configure();
      stubNetwork({ '/api/v1/manga/1/thumbnail': '/api/v1/manga/1/chapter/1/page/0' });
      const res = await call('/api/v1/manga/1/thumbnail');
      expect(res.status).toBe(502);
      expect(hits).toEqual(['/api/v1/manga/1/thumbnail']);
    });

    it('still follows a redirect to another thumbnail path', async () => {
      await configure();
      stubNetwork({ '/api/v1/manga/1/thumbnail': '/api/v1/manga/2/thumbnail' });
      const res = await call('/api/v1/manga/1/thumbnail');
      expect(res.status).toBe(200);
      expect(hits).toEqual(['/api/v1/manga/1/thumbnail', '/api/v1/manga/2/thumbnail']);
    });
  });
});
