import { POST } from '@/app/api/mcp/route';

// JSON-RPC results are free-form per method; tests index into them directly.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type McpRpcResult = { status: number; body: any; headers: Headers };

const BASE = 'http://localhost:3000/api/mcp';
const PROTOCOL_VERSION = '2025-06-18';

let nextId = 1;

/** Parse a JSON or SSE response body into the last JSON-RPC message it carries. */
async function readBody(res: Response): Promise<unknown> {
  const text = await res.text();
  if (text === '') return null;
  const ct = res.headers.get('content-type') ?? '';
  if (ct.includes('text/event-stream')) {
    const datas = text
      .split('\n')
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice('data:'.length).trim())
      .filter((d) => d !== '');
    const last = datas.at(-1);
    return last === undefined ? null : JSON.parse(last);
  }
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function post(
  token: string | null,
  payload: object,
  extraHeaders: Record<string, string> = {},
): Promise<McpRpcResult> {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
    'mcp-protocol-version': PROTOCOL_VERSION,
    ...extraHeaders,
  };
  if (token !== null) headers.authorization = `Bearer ${token}`;
  const res = await POST(
    new Request(BASE, { method: 'POST', headers, body: JSON.stringify(payload) }),
  );
  return { status: res.status, body: await readBody(res), headers: res.headers };
}

/**
 * POST one JSON-RPC request to the MCP route. Stateless serving answers each
 * request from a fresh server, so no prior `initialize` is needed; pass
 * `token: null` to send no Authorization header, or `headers` for raw ones.
 */
export async function mcpRpc(
  token: string | null,
  method: string,
  params?: object,
  headers?: Record<string, string>,
): Promise<McpRpcResult> {
  const msg: Record<string, unknown> = { jsonrpc: '2.0', id: nextId++, method };
  if (params !== undefined) msg.params = params;
  return post(token, msg, headers);
}

export function initializeParams(): object {
  return {
    protocolVersion: PROTOCOL_VERSION,
    capabilities: {},
    clientInfo: { name: 'test-client', version: '0.0.0' },
  };
}
