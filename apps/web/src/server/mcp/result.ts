import type { CallToolResult } from '@modelcontextprotocol/server';
import type { RouteResult } from '@/server/mcp/dispatch';

export const MAX_TOOL_TEXT = 100_000;
const TRUNCATED_NOTE = '\n[truncated: result too large, narrow the query or use limit/offset]';

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function formatIssues(issues: unknown): string | null {
  if (!Array.isArray(issues) || issues.length === 0) return null;
  const parts = issues.map((i) => {
    if (!isPlainObject(i)) return String(i);
    const path = Array.isArray(i.path) && i.path.length > 0 ? `${i.path.join('.')}: ` : '';
    return `${path}${typeof i.message === 'string' ? i.message : 'invalid'}`;
  });
  return parts.join('; ');
}

/** The route's own error message: `message`, else string `error`, else text body. */
function errorMessage(r: RouteResult): string | null {
  if (isPlainObject(r.json)) {
    const msg =
      typeof r.json.message === 'string'
        ? r.json.message
        : typeof r.json.error === 'string'
          ? r.json.error
          : null;
    const issues = formatIssues(r.json.issues);
    if (msg !== null && issues !== null) return `${msg} (${issues})`;
    return msg ?? issues;
  }
  return r.text;
}

function capped(text: string): { text: string; truncated: boolean } {
  if (text.length <= MAX_TOOL_TEXT) return { text, truncated: false };
  return { text: text.slice(0, MAX_TOOL_TEXT) + TRUNCATED_NOTE, truncated: true };
}

function errorResult(text: string): CallToolResult {
  return { isError: true, content: [{ type: 'text', text: capped(text).text }] };
}

/** Map a dispatched route response to an MCP tool result. */
export function toToolResult(r: RouteResult): CallToolResult {
  if (r.status >= 200 && r.status < 300) {
    if (r.json === null || r.json === undefined) {
      return { content: [{ type: 'text', text: capped(r.text ?? `OK (${r.status})`).text }] };
    }
    const { text, truncated } = capped(JSON.stringify(r.json));
    const result: CallToolResult = { content: [{ type: 'text', text }] };
    if (!truncated) {
      if (isPlainObject(r.json)) result.structuredContent = r.json;
      else if (Array.isArray(r.json)) result.structuredContent = { items: r.json };
    }
    return result;
  }
  const msg = errorMessage(r);
  if (r.status === 401 || r.status === 403) {
    return errorResult(`Permission denied: ${msg ?? 'the signed-in user cannot do this'}`);
  }
  if (r.status === 404) return errorResult(`Not found: ${msg ?? 'no such resource'}`);
  if (r.status >= 400 && r.status < 500) {
    return errorResult(`Request rejected (${r.status}): ${msg ?? 'invalid request'}`);
  }
  if (r.status >= 500) return errorResult(`Server error (${r.status})`);
  return errorResult(`Unexpected response (${r.status})`);
}
