import { NextResponse } from 'next/server';

/** Public OAuth endpoints are called cross-origin by browser-based MCP clients. */
export const CORS = { 'access-control-allow-origin': '*' };

/** 204 answer to a CORS preflight for a POST + JSON/form endpoint. */
export function corsPreflight(): NextResponse {
  return new NextResponse(null, {
    status: 204,
    headers: {
      ...CORS,
      'access-control-allow-methods': 'POST, OPTIONS',
      'access-control-allow-headers': 'content-type',
      'access-control-max-age': '86400',
    },
  });
}

/** Headers a browser-based MCP client (e.g. MCP Inspector) needs on /api/mcp. */
export const MCP_CORS_EXPOSE = {
  ...CORS,
  'access-control-expose-headers': 'WWW-Authenticate, Mcp-Session-Id',
};

/** 204 answer to a CORS preflight for the MCP endpoint. */
export function mcpCorsPreflight(): NextResponse {
  return new NextResponse(null, {
    status: 204,
    headers: {
      ...MCP_CORS_EXPOSE,
      'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
      'access-control-allow-headers':
        'authorization, content-type, mcp-protocol-version, mcp-session-id, last-event-id',
      'access-control-max-age': '86400',
    },
  });
}

/** Copy of `res` with the MCP CORS headers added (headers may be immutable). */
export function withMcpCors(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(MCP_CORS_EXPOSE)) headers.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}
