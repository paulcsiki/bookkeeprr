import { NextRequest } from 'next/server';
import { getUser } from '@/server/db/users';
import { getAgentContext } from '@/server/mcp/agent-context';
import { logger } from '@/server/logger';
import type { RouteRef } from '@/server/mcp/route-ref';

export type CallRouteInput = {
  params?: Record<string, string | number>;
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
};

export type RouteResult = { status: number; json: unknown; text: string | null };

class InvalidPathParam extends Error {}

/** Placeholder names in an OpenAPI-style path (`/api/series/{id}` -> ['id']). */
function placeholderNames(path: string): string[] {
  return [...path.matchAll(/\{([^}]+)\}/g)].map((m) => m[1] as string);
}

/**
 * Fill `{name}` placeholders; every placeholder must have a param. Empty, '.'
 * and '..' values are rejected: URL normalization would otherwise retarget the
 * request to a different route.
 */
function fillPath(path: string, params: Record<string, string>): string {
  return path.replace(/\{([^}]+)\}/g, (_, name: string) => {
    const v = params[name];
    if (v === undefined) throw new Error(`callRoute: missing path param "${name}" for ${path}`);
    if (v === '' || v === '.' || v === '..') throw new InvalidPathParam(name);
    return encodeURIComponent(v);
  });
}

/** Header values must be printable ASCII; client names come from unauthenticated DCR. */
function headerSafe(v: string): string {
  return v.replace(/[^\x20-\x7e]/g, '?');
}

function isJsonContentType(ct: string): boolean {
  const base = ct.split(';')[0]?.trim().toLowerCase() ?? '';
  return base === 'application/json' || base.endsWith('+json');
}

function isTextContentType(ct: string): boolean {
  const base = ct.split(';')[0]?.trim().toLowerCase() ?? '';
  return (
    base === '' ||
    base.startsWith('text/') ||
    base === 'application/xml' ||
    base.endsWith('+xml') ||
    base === 'application/javascript'
  );
}

async function readResponse(res: Response): Promise<RouteResult> {
  const status = res.status;
  if (res.body === null) return { status, json: null, text: null };
  const ct = res.headers.get('content-type') ?? '';
  if (isJsonContentType(ct)) {
    const raw = await res.text();
    if (raw === '') return { status, json: null, text: null };
    try {
      return { status, json: JSON.parse(raw) as unknown, text: null };
    } catch {
      return { status, json: null, text: raw };
    }
  }
  if (isTextContentType(ct)) {
    const raw = await res.text();
    return { status, json: null, text: raw === '' ? null : raw };
  }
  // Binary (images, archives, audio, ...): never surfaced to the agent.
  await res.body.cancel().catch(() => undefined);
  return { status, json: null, text: null };
}

/**
 * Invoke an API route handler in-process as the current MCP agent.
 *
 * Must run inside `runAsAgent`: identity comes from the agent context, which
 * every resolver honours, so the synthetic request carries no credentials.
 * Reproduces the proxy gate (many routes rely on it for auth) and enforces
 * read-only grants centrally.
 */
export async function callRoute(ref: RouteRef, input: CallRouteInput = {}): Promise<RouteResult> {
  const ctx = getAgentContext();
  if (ctx === null) throw new Error('callRoute must run inside an agent context');

  // Same gate as src/proxy.ts: a live, enabled user who has set a password.
  const user = await getUser(ctx.userId);
  if (user === null || user.disabled) {
    return { status: 401, json: { message: 'Unauthorized' }, text: null };
  }
  if (user.mustChangePassword) {
    return { status: 403, json: { message: 'Password change required' }, text: null };
  }
  // Fail closed: anything but an explicit full grant is read-only.
  if (ctx.access !== 'full' && !ref.safe) {
    return { status: 403, json: { message: 'This agent has read-only access' }, text: null };
  }

  // Only the path's own placeholders reach the handler's ctx.params.
  const supplied = input.params ?? {};
  const params: Record<string, string> = {};
  for (const name of placeholderNames(ref.path)) {
    const v = supplied[name];
    if (v !== undefined) params[name] = String(v);
  }
  let filled: string;
  try {
    filled = fillPath(ref.path, params);
  } catch (err) {
    if (err instanceof InvalidPathParam) {
      return { status: 400, json: { message: 'Invalid path parameter' }, text: null };
    }
    throw err;
  }
  const url = new URL(filled, ctx.publicOrigin);
  for (const [k, v] of Object.entries(input.query ?? {})) {
    if (v !== undefined) url.searchParams.set(k, String(v));
  }

  const origin = new URL(ctx.publicOrigin);
  const headers = new Headers({
    'content-type': 'application/json',
    'user-agent': headerSafe(`bookkeeprr-mcp (${ctx.clientName})`),
    'x-forwarded-proto': origin.protocol.replace(/:$/, ''),
    'x-forwarded-host': origin.host,
  });
  const hasBody = input.body !== undefined && ref.method !== 'GET';
  const req = new NextRequest(url, {
    method: ref.method,
    headers,
    body: hasBody ? JSON.stringify(input.body) : undefined,
  });

  let res: Response;
  try {
    res = await ref.handler(req, { params: Promise.resolve(params) });
  } catch (err) {
    // Log the route only, never the agent's arguments.
    logger().error(
      { err, method: ref.method, path: ref.path },
      'mcp dispatch: route handler threw',
    );
    return { status: 500, json: null, text: null };
  }
  return readResponse(res);
}
