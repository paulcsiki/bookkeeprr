import type { NextRequest } from 'next/server';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type RouteHandler = (
  req: NextRequest,
  ctx: { params: Promise<Record<string, string>> },
) => Promise<Response> | Response;

/**
 * A reference from an MCP tool to one API route handler. `path` uses the
 * OpenAPI style of the route inventory (`/api/series/{id}`) so the MCP drift
 * guard can match it against the route tree. `safe` means "changes nothing":
 * read-only agents may only dispatch safe routes.
 */
export type RouteRef = { method: HttpMethod; path: string; handler: RouteHandler; safe: boolean };

/**
 * Build a RouteRef. `handler` is the route module's exported function; it is
 * typed `unknown` because route modules declare narrower ctx types
 * (`{ params: Promise<{ id: string }> }`, no ctx, or no args at all), all of
 * which accept the `(req, { params })` call the dispatcher makes.
 */
export function route(
  method: HttpMethod,
  path: string,
  handler: unknown,
  opts?: { safe?: boolean },
): RouteRef {
  if (typeof handler !== 'function') {
    throw new Error(`route(${method} ${path}): handler is not a function`);
  }
  return {
    method,
    path,
    handler: handler as RouteHandler,
    safe: opts?.safe ?? method === 'GET',
  };
}
