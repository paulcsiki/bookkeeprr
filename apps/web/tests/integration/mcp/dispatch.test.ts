import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { NextResponse, type NextRequest } from 'next/server';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { insertUser, updateUser } from '@/server/db/users';
import { runAsAgent, type AgentContext } from '@/server/mcp/agent-context';
import { route } from '@/server/mcp/route-ref';
import { callRoute } from '@/server/mcp/dispatch';
import { defineTool, invokeTool, isReadOnlyTool, simpleTool } from '@/server/mcp/define-tool';
import { GET as getSeries, PATCH as patchSeries } from '@/app/api/series/[id]/route';
import { GET as listDownloads } from '@/app/api/downloads/route';

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb();
});
afterEach(() => h.cleanup());

async function makeUser(username: string, role: 'admin' | 'user' = 'user') {
  return insertUser({ username, passwordHash: 'x', role, mustChangePassword: false });
}

function ctxFor(
  u: { id: number; role: 'admin' | 'user'; username: string },
  access: 'full' | 'read' = 'full',
): AgentContext {
  return {
    userId: u.id,
    role: u.role,
    username: u.username,
    grantId: 7,
    access,
    clientName: 'Test Agent',
    publicOrigin: 'https://books.example.com',
  };
}

const seriesGet = route('GET', '/api/series/{id}', getSeries);
const seriesPatch = route('PATCH', '/api/series/{id}', patchSeries);

describe('route()', () => {
  it('defaults safe to GET-only and honours an explicit flag', () => {
    expect(seriesGet.safe).toBe(true);
    expect(seriesPatch.safe).toBe(false);
    expect(route('POST', '/api/x', () => new Response(null), { safe: true }).safe).toBe(true);
    expect(route('GET', '/api/x', () => new Response(null), { safe: false }).safe).toBe(false);
  });

  it('rejects a non-function handler', () => {
    expect(() => route('GET', '/api/x', undefined)).toThrow();
  });
});

describe('callRoute', () => {
  it('dispatches to the real GET /api/series/{id} handler and returns JSON', async () => {
    const u = await makeUser('alice');
    const r = await runAsAgent(ctxFor(u), () =>
      callRoute(seriesGet, { params: { id: h.seriesId } }),
    );
    expect(r.status).toBe(200);
    expect((r.json as { id: number }).id).toBe(h.seriesId);
    expect((r.json as { titleEnglish: string }).titleEnglish).toBe('Test Series');
  });

  it('throws outside an agent context', async () => {
    await expect(callRoute(seriesGet, { params: { id: h.seriesId } })).rejects.toThrow(
      /agent context/i,
    );
  });

  it('refuses unsafe routes for a read-only agent without invoking the handler', async () => {
    const u = await makeUser('alice');
    const r = await runAsAgent(ctxFor(u, 'read'), () =>
      callRoute(seriesPatch, { params: { id: h.seriesId }, body: { monitored: false } }),
    );
    expect(r).toEqual({
      status: 403,
      json: { message: 'This agent has read-only access' },
      text: null,
    });
  });

  it('allows a POST marked safe for a read-only agent', async () => {
    const u = await makeUser('alice');
    let seen: unknown = null;
    const ref = route(
      'POST',
      '/api/things/search',
      async (req: NextRequest) => {
        seen = await req.json();
        return NextResponse.json({ ok: true });
      },
      { safe: true },
    );
    const r = await runAsAgent(ctxFor(u, 'read'), () => callRoute(ref, { body: { q: 'x' } }));
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ ok: true });
    expect(seen).toEqual({ q: 'x' });
  });

  it('returns 401 for a disabled or missing user, 403 for mustChangePassword', async () => {
    const u = await makeUser('alice');
    await updateUser(u.id, { disabled: true });
    const disabled = await runAsAgent(ctxFor(u), () =>
      callRoute(seriesGet, { params: { id: h.seriesId } }),
    );
    expect(disabled.status).toBe(401);

    const missing = await runAsAgent(ctxFor({ ...u, id: 99_999 }), () =>
      callRoute(seriesGet, { params: { id: h.seriesId } }),
    );
    expect(missing.status).toBe(401);

    const m = await makeUser('bob');
    await updateUser(m.id, { mustChangePassword: true });
    const mcp = await runAsAgent(ctxFor(m), () =>
      callRoute(seriesGet, { params: { id: h.seriesId } }),
    );
    expect(mcp.status).toBe(403);
  });

  it('works for a route that relies only on the proxy gate (GET /api/downloads)', async () => {
    const u = await makeUser('alice');
    const r = await runAsAgent(ctxFor(u), () =>
      callRoute(route('GET', '/api/downloads', listDownloads)),
    );
    expect(r.status).toBe(200);
    expect(r.json).not.toBeNull();
  });

  it('builds the request on the public origin with forwarded headers, query and user-agent', async () => {
    const u = await makeUser('alice');
    let req: NextRequest | null = null;
    let params: Record<string, string> | null = null;
    const ref = route(
      'GET',
      '/api/items/{id}/sub/{name}',
      async (r: NextRequest, c: { params: Promise<Record<string, string>> }) => {
        req = r;
        params = await c.params;
        return NextResponse.json({});
      },
    );
    await runAsAgent(ctxFor(u), () =>
      callRoute(ref, {
        params: { id: 5, name: 'a b/c' },
        query: { limit: 10, flag: true, skip: undefined, q: 'x&y' },
      }),
    );
    const r = req as unknown as NextRequest;
    expect(r.nextUrl.origin).toBe('https://books.example.com');
    expect(r.nextUrl.pathname).toBe('/api/items/5/sub/a%20b%2Fc');
    expect(r.nextUrl.searchParams.get('limit')).toBe('10');
    expect(r.nextUrl.searchParams.get('flag')).toBe('true');
    expect(r.nextUrl.searchParams.has('skip')).toBe(false);
    expect(r.nextUrl.searchParams.get('q')).toBe('x&y');
    expect(r.headers.get('x-forwarded-proto')).toBe('https');
    expect(r.headers.get('x-forwarded-host')).toBe('books.example.com');
    expect(r.headers.get('user-agent')).toBe('bookkeeprr-mcp (Test Agent)');
    expect(r.headers.get('cookie')).toBeNull();
    expect(r.headers.get('authorization')).toBeNull();
    expect(params).toEqual({ id: '5', name: 'a b/c' });
  });

  it('sanitizes a non-ASCII or control-char client name in the user-agent', async () => {
    const u = await makeUser('alice');
    let ua: string | null = null;
    const ref = route('GET', '/api/ua', (r: NextRequest) => {
      ua = r.headers.get('user-agent');
      return NextResponse.json({});
    });
    const r = await runAsAgent({ ...ctxFor(u), clientName: 'Claude ✨ 日本\n' }, () =>
      callRoute(ref),
    );
    expect(r.status).toBe(200);
    expect(ua).toBe('bookkeeprr-mcp (Claude ? ???)');
  });

  it('rejects empty, "." and ".." path params with 400 without invoking the handler', async () => {
    const u = await makeUser('alice');
    let called = false;
    const ref = route('GET', '/api/items/{id}', () => {
      called = true;
      return NextResponse.json({});
    });
    for (const id of ['', '.', '..']) {
      const r = await runAsAgent(ctxFor(u), () => callRoute(ref, { params: { id } }));
      expect(r).toEqual({ status: 400, json: { message: 'Invalid path parameter' }, text: null });
    }
    expect(called).toBe(false);
  });

  it('passes only path placeholders to ctx.params', async () => {
    const u = await makeUser('alice');
    let params: Record<string, string> | null = null;
    const ref = route(
      'GET',
      '/api/items/{id}',
      async (_r: NextRequest, c: { params: Promise<Record<string, string>> }) => {
        params = await c.params;
        return NextResponse.json({});
      },
    );
    await runAsAgent(ctxFor(u), () => callRoute(ref, { params: { id: 3, extra: 'x' } }));
    expect(params).toEqual({ id: '3' });
  });

  it('fails closed: an unknown access level is treated as read-only', async () => {
    const u = await makeUser('alice');
    const ctx = { ...ctxFor(u), access: 'bogus' as unknown as 'full' };
    const r = await runAsAgent(ctx, () =>
      callRoute(seriesPatch, { params: { id: h.seriesId }, body: {} }),
    );
    expect(r.status).toBe(403);
  });

  it('maps a throwing handler to a 500 result', async () => {
    const u = await makeUser('alice');
    const ref = route('GET', '/api/boom', () => {
      throw new Error('boom');
    });
    const r = await runAsAgent(ctxFor(u), () => callRoute(ref));
    expect(r).toEqual({ status: 500, json: null, text: null });
  });

  it('throws when a path placeholder has no param', async () => {
    const u = await makeUser('alice');
    await expect(runAsAgent(ctxFor(u), () => callRoute(seriesGet, {}))).rejects.toThrow(/id/);
  });

  it('invokes zero-arg handlers and maps text and binary responses', async () => {
    const u = await makeUser('alice');
    const text = route('GET', '/api/t', () => new Response('hello', { status: 200 }));
    const bin = route(
      'GET',
      '/api/b',
      () =>
        new Response(new Uint8Array([1, 2, 3]), {
          headers: { 'content-type': 'image/png' },
        }),
    );
    const empty = route('DELETE', '/api/e', () => new Response(null, { status: 204 }));
    const [t, b, e] = await runAsAgent(ctxFor(u), () =>
      Promise.all([callRoute(text), callRoute(bin), callRoute(empty)]),
    );
    expect(t).toEqual({ status: 200, json: null, text: 'hello' });
    expect(b).toEqual({ status: 200, json: null, text: null });
    expect(e).toEqual({ status: 204, json: null, text: null });
  });
});

describe('defineTool', () => {
  const input = z.object({ id: z.number() });

  it('call() dispatches declared routes and maps the result', async () => {
    const u = await makeUser('alice');
    const tool = defineTool({
      name: 'get_series',
      title: 'Get series',
      description: 'Series detail',
      input,
      routes: [seriesGet],
      run: (args, call) => call(seriesGet, { params: { id: args.id } }),
    });
    const res = await runAsAgent(ctxFor(u), () => invokeTool(tool, { id: h.seriesId }));
    expect(res.isError).toBeFalsy();
    expect((res.structuredContent as { id: number }).id).toBe(h.seriesId);
  });

  it('call() throws for a route the tool did not declare', async () => {
    const u = await makeUser('alice');
    const tool = defineTool({
      name: 'sneaky',
      title: 'Sneaky',
      description: 'x',
      input,
      routes: [seriesGet],
      run: (args, call) => call(seriesPatch, { params: { id: args.id }, body: {} }),
    });
    await expect(runAsAgent(ctxFor(u), () => invokeTool(tool, { id: h.seriesId }))).rejects.toThrow(
      /not declared/,
    );
  });

  it('simpleTool covers the one-route case; isReadOnlyTool checks every route', async () => {
    const u = await makeUser('alice');
    const t = simpleTool({
      name: 'get_series',
      title: 'Get series',
      description: 'x',
      input,
      ref: seriesGet,
      toInput: (a) => ({ params: { id: a.id } }),
    });
    expect(t.routes).toEqual([seriesGet]);
    expect(isReadOnlyTool(t)).toBe(true);
    const w = simpleTool({
      name: 'update_series',
      title: 'Update series',
      description: 'x',
      input,
      ref: seriesPatch,
      toInput: (a) => ({ params: { id: a.id } }),
    });
    expect(isReadOnlyTool(w)).toBe(false);
    const res = await runAsAgent(ctxFor(u), () => invokeTool(t, { id: h.seriesId }));
    expect((res.structuredContent as { id: number }).id).toBe(h.seriesId);
  });
});
